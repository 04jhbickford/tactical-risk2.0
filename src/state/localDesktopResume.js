// Desktop refresh reloads the local autosave into the phase it was saved in.
// Online matches stay on the multiplayer resume path. A missing save stays
// on the home screen.

const LOCAL_RESUME_PHASES = new Set([
  'playing',
  'unit_placement',
  'capital_placement',
  'territory_draft',
]);

// A resigned or finished local game is not a continue. Hotseat keeps the
// save while another human is still in.
export function isFinishedLocalSave(save) {
  if (!save || typeof save !== 'object') return false;
  if (save.isMultiplayer) return false;
  if (save.gameOver) return true;
  const humans = (save.players || []).filter((player) => player && !player.isAI);
  if (!humans.length) return false;
  return humans.every((player) => player.surrendered);
}

export function shouldResumeLocalDesktopSave({
  width,
  save,
  onlineMatch = false,
} = {}) {
  const n = Number(width);
  if (!Number.isFinite(n) || n < 1024) return false;
  if (onlineMatch) return false;
  if (!save || typeof save !== 'object') return false;
  if (save.isMultiplayer) return false;
  if (isFinishedLocalSave(save)) return false;
  return LOCAL_RESUME_PHASES.has(save.phase);
}

const PLAYING_PHASE_ORDER = [
  'develop_tech',
  'purchase',
  'combat_move',
  'combat',
  'non_combat_move',
  'mobilize',
  'collect_income',
];

let localMatchSeq = 0;

export function newLocalMatchId() {
  localMatchSeq += 1;
  return `m${Date.now().toString(36)}${localMatchSeq.toString(36)}`;
}

// Playing cursor. Setup saves have none. A later round, a later seat,
// or a later phase in that seat is forward.
export function desktopTurnCursor(save) {
  if (!save || save.phase !== 'playing') return null;
  const phaseIndex = PLAYING_PHASE_ORDER.indexOf(save.turnPhase);
  if (phaseIndex < 0) return null;
  const round = Math.max(1, Number(save.round) || 1);
  const seat = Math.max(0, Number(save.currentPlayerIndex) || 0);
  return round * 1000 + seat * 10 + phaseIndex;
}

// A stale autosave from before the turn ended must not replace the
// completed turn of the same local match. A different match may overwrite.
export function shouldAcceptDesktopAutosave(previous, next) {
  if (!next || typeof next !== 'object') return false;
  if (!previous || typeof previous !== 'object') return true;
  const prevId = String(previous.localMatchId || '');
  const nextId = String(next.localMatchId || '');
  if (!prevId || !nextId || prevId !== nextId) return true;
  const prevCursor = desktopTurnCursor(previous);
  const nextCursor = desktopTurnCursor(next);
  if (prevCursor == null || nextCursor == null) return true;
  return nextCursor >= prevCursor;
}

// End Phase from non-combat (nothing left to place) or from mobilize
// (everything placed) hands the seat to the next player in that click.
// Collect Income does the same when a build still lands on it.
export function clickEndsHumanTurn(gameState) {
  if (!gameState || gameState.phase !== 'playing') return false;
  const phase = gameState.turnPhase;
  const playerId = gameState.currentPlayer?.id;
  if (!playerId) return false;
  const pending = (gameState.pendingPurchases || []).filter((row) => row?.owner === playerId);
  const remaining = pending.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  if (phase === 'collect_income') return true;
  if (phase === 'mobilize') return remaining === 0;
  if (phase === 'non_combat_move') return remaining === 0;
  return false;
}

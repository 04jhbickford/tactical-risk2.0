// Action Log - tracks and displays all player actions during the game
// Now integrated into the sidebar/player panel

import { possessivePhrase } from '../utils/possessive.js';
import { emitGameEvent, mapActionLogTypeToKind, shouldFanOutActionLogType } from '../multiplayer/gameEventLog.js';

// One combat or non-combat move. Player, counts, origin, and destination
// stay on the line. Separate moves are not folded into "Moved to X".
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

export const ACTION_LOG_STORAGE_PREFIX = 'tacticalRisk_actionLog_';

export function actionLogStorageKey(matchId) {
  const id = String(matchId || '').replace(/[^\w.-]/g, '').slice(0, 48);
  return id ? `${ACTION_LOG_STORAGE_PREFIX}${id}` : '';
}

let restoredEntrySeq = 0;

export function serializeActionLog(entries) {
  return (Array.isArray(entries) ? entries : []).map((entry) => ({
    type: entry?.type || '',
    data: entry?.data || {},
    timestamp: entry?.timestamp instanceof Date
      ? entry.timestamp.toISOString()
      : (entry?.timestamp || null),
    round: entry?.round || 1,
    playerName: String(entry?.player?.name || entry?.playerName || ''),
  }));
}

export function persistActionLog(storage, matchId, entries) {
  const key = actionLogStorageKey(matchId);
  if (!key || !storage?.setItem) return false;
  try {
    storage.setItem(key, JSON.stringify(serializeActionLog(entries)));
    return true;
  } catch {
    return false;
  }
}

export function readPersistedActionLog(storage, matchId) {
  const key = actionLogStorageKey(matchId);
  if (!key || !storage?.getItem) return [];
  try {
    const parsed = JSON.parse(storage.getItem(key) || 'null');
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => {
      restoredEntrySeq += 1;
      const playerName = String(entry?.playerName || '');
      return {
        id: `restored-${restoredEntrySeq}`,
        type: entry?.type || '',
        data: entry?.data || {},
        timestamp: new Date(entry?.timestamp || Date.now()),
        round: entry?.round || 1,
        player: playerName ? { name: playerName } : null,
        playerName,
      };
    });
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
      lines.push(text);
    }
  }
  return lines;
}

export function panelLogView(entries, gameState) {
  const local = entriesForLogTab(entries);
  const seen = new Set(local.map((entry) => String(entry?.data?.message || '').replace(/\s+/g, ' ').trim()));
  const synced = syncedActionLines(gameState).filter((line) => line && !seen.has(line));
  return { local, synced };
}

export function summarizeLogEntry(entry) {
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

    this.gameState = gameState;
    this.matchId = gameState?.localMatchId || '';
    this.sessionId = this.matchId
      || this.sessionId
      || `g${Date.now().toString(36)}`;
    this.entries = readPersistedActionLog(
      typeof globalThis !== 'undefined' ? globalThis.localStorage : null,
      this.matchId,
    );
    if (gameState) {
      gameState.onNcmAirDestroyed = (rows, copy) => this.logAirDestroyed(rows, copy);
    }
    // Note: Visual rendering is handled by PlayerPanel
  }

  show() {
    // No-op: display handled by PlayerPanel
  }

  hide() {
    // No-op: display handled by PlayerPanel
  }

  // Log a game action that stays on this device. AI turns use this so the
  // synced game doc does not grow a second copy of every action.
  logLocal(type, data) {
    this._push(type, data);
  }

  // Log a game action
  log(type, data) {
    this._push(type, data);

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

  _push(type, data) {
    const entry = {
      id: Date.now() + Math.random(),
      type,
      data,
      timestamp: new Date(),
      round: this.gameState?.round || 1,
      player: this.gameState?.currentPlayer || null,
    };

    this.entries.push(entry);

    if (Number.isFinite(this.maxEntries) && this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
    }

    try { this.onAppend?.(); } catch { /* panel may be unmounted */ }
    persistActionLog(
      typeof globalThis !== 'undefined' ? globalThis.localStorage : null,
      this.matchId,
      this.entries,
    );
  }

  // Convenience methods for common actions
  logMove(from, to, units, player) {
    this.log('move', {
      message: formatCombatMoveMessage(player?.name, units, from, to),
      from, to, units,
      color: player.color
    });
  }

  logAttack(from, to, attacker, defender, units) {
    void defender;
    this.log('attack', {
      message: formatCombatMoveMessage(attacker?.name, units, from, to),
      from, to, units: units || [],
      color: attacker?.color
    });
  }

  logCombatResult(territory, result, attacker, defender) {
    const winner = result.winner === 'attacker' ? attacker.name : defender?.name || 'Defender';
    this.log('combat', {
      message: `Battle at ${territory}: ${winner} wins! (${result.attackHits} vs ${result.defenseHits} hits)`,
      territory, result,
      color: result.winner === 'attacker' ? attacker.color : defender?.color || '#888'
    });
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

    this.log('combat-summary', {
      message: `⚔️ ${territory}: ${attacker.name} vs ${defender?.name || 'Defender'} → ${winnerName} ${outcome}`,
      detail: `Losses: ${attacker.name} lost ${attackerLossStr}, ${defender?.name || 'Defender'} lost ${defenderLossStr}`,
      territory,
      attacker: attacker.name,
      defender: defender?.name || 'Defender',
      winner: winnerName,
      conquered,
      color: winner === 'attacker' ? attacker.color : defender?.color || '#888'
    });
  }

  logCapture(territory, player) {
    this.log('capture', {
      message: `${player.name} captures ${territory}!`,
      territory,
      color: player.color
    });
  }

  logPurchase(units, player) {
    const unitStr = units.map(u => `${u.quantity} ${u.type}`).join(', ');
    this.log('purchase', {
      message: `${player.name} purchased ${unitStr}`,
      units,
      color: player.color
    });
  }

  logCapitalPlacement(territory, player) {
    this.log('capital', {
      message: `${player.name} placed capital at ${territory}`,
      territory,
      color: player.color
    });
  }

  logPhaseChange(phase, player) {
    this.log('phase', {
      message: `${player.name}: ${phase}`,
      phase,
      color: player.color
    });
  }

  logTurnStart(player, round) {
    this.log('turn', {
      message: `Round ${round} - ${possessivePhrase(player.name, 'turn')} begins`,
      round,
      color: player.color
    });
  }

  logTechResearch(player, techName, success) {
    if (success) {
      this.log('tech', {
        message: `${player.name} unlocked ${techName}!`,
        tech: techName,
        color: player.color
      });
    } else {
      this.log('tech', {
        message: `${player.name} failed to research technology`,
        color: player.color
      });
    }
  }

  logCardTrade(player, value) {
    this.log('cards', {
      message: `${player.name} traded RISK cards for ${value} IPCs`,
      value,
      color: player.color
    });
  }

  logCardEarned(player, cardType) {
    this.log('card-earned', {
      message: `${player.name} earned a Risk card: ${cardType}`,
      cardType,
      color: player.color
    });
  }

  logIncome(player, amount) {
    this.log('income', {
      message: `${player.name} collected ${amount} IPCs`,
      amount,
      color: player.color
    });
  }

  logInitialPlacement(player, unitType, territory) {
    this.log('placement', {
      message: `${player.name} placed ${unitType} in ${territory}`,
      unitType,
      territory,
      color: player.color
    });
  }

  logNonCombatMove(from, to, units, player) {
    this.log('ncm', {
      message: formatCombatMoveMessage(player?.name, units, from, to),
      from, to, units,
      color: player.color
    });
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
    const unitStr = units.map(u => `${u.quantity || 1} ${u.type}`).join(', ');
    this.log('mobilize', {
      message: `${player.name} deployed ${unitStr} to ${territory}`,
      territory, units,
      color: player.color
    });
  }

  // Note: Visual rendering methods removed - display is handled by PlayerPanel's Log tab

  // Get entries for save/load
  toJSON() {
    return this.entries.map(e => ({
      type: e.type,
      data: e.data,
      timestamp: e.timestamp.toISOString(),
      round: e.round,
    }));
  }

  loadFromJSON(data) {
    this.entries = data.map(e => ({
      ...e,
      id: Date.now() + Math.random(),
      timestamp: new Date(e.timestamp),
    }));
    this._render();
  }
}

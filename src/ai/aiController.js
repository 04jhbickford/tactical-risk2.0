// AI Controller - manages AI players and triggers their turns
// Handles ALL game phases autonomously for AI players

import { AIPlayer } from './aiPlayer.js';
import { GAME_PHASES, TURN_PHASES } from '../state/gameState.js';
import { techDisplayName } from '../state/radioDeception.js';
import { DIRECT_TECH_IPC_COST, airUnitsEnabled, navalUnitsEnabled, unitFamilyEnabled } from '../gameOptions.js';
import {
  battleSphereEnabled,
  firstSelectableBattleSphereGroup,
  groupIdForTech,
} from '../state/battleSphere.js';
import { groupsWithCarriedTechTokens } from '../state/techDiceTokens.js';
import { transportCargoLimits, unitMoveRange } from '../state/techStats.js';
import { tacticalBombersEnabled } from '../state/tacticalPairing.js';
import { MECHANIZED_INFANTRY, mechanizedInfantryEnabled } from '../state/mechanizedInfantry.js';
import { capitalChoicePool, pickCapitalFromPool } from './capitalSpacing.js';
import {
  allowsLosingTrade,
  captureWinsGame,
  difficultyKnobs,
  normalizeAiDifficulty,
} from './difficulty.js';
import {
  attackPriorityBonus,
  capitalBiasScore,
  capitalPlacementFacts,
  layeredKnobs,
  normalizeAiSpecialization,
  nukeUnitType,
  NUKE_TECH_CANDIDATES,
  preferredTechId,
  techBias,
  tiltPurchasePriorities,
} from './specialization.js';
import {
  defensiveAttackFacts,
  holdsContinent,
  planDefensiveBridgeBlock,
  planDefensiveHoldMoves,
  planDefensiveSubs,
} from './defensiveAi.js';
import {
  adjacentSeas,
  countOwned,
  isIslandCapital,
  landMoveTargets,
  pickAdmiralAssault,
  pickIslandAssault,
  pickSecondaryFactorySite,
  pickTransportLoad,
  pickTransportSail,
  planAdmiralNavyPurchases,
  planIslandNavyPurchases,
} from './islandNavy.js';
import {
  admiralSeaZone,
  bombardierHasInfantryFloor,
  destroyerInSea,
  filterBomberCommitments,
  planBomberGuard,
  planDestroyerEscort,
  planFleetAttack,
  planLandBridgeBlock,
  planBlitzkriegSupport,
  splitBlitzkriegCommitments,
  blitzkriegTwoMoveTargets,
  territoryPutsBombersInFactoryRange,
  transportsLackDestroyer,
} from './specializationMoves.js';
import {
  capitalApproachThreats,
  capitalIsLost,
  capitalNeedsSetupDefense,
  filterMovesThatUnprotect,
  orderPlacementSpots,
  pickStrafeTarget,
  planProtectExpensiveStacks,
  protectionMoveKey,
  strafeIsLegal,
} from './coreStrategies.js';

export class AIController {
  constructor() {
    this.gameState = null;
    this.aiPlayers = {}; // playerId -> AIPlayer instance
    this.isProcessing = false;
    this._strafeBattle = null;
    this.onAction = null; // Callback when AI takes action
    this.unitDefs = null;
    this.skipMode = false; // Fast-forward AI moves
    this.onStatusUpdate = null; // Callback for AI status messages
    this.canActCheck = null; // Optional authority gate (multiplayer: host only)
    this._checkTimeout = null; // For debouncing AI checks
    this._unsubscribe = null; // Game state subscription
    this.actionLog = null; // Action log for logging AI moves
  }

  // Allow user to skip/fast-forward AI moves
  setSkipMode(skip) {
    this.skipMode = skip;
  }

  toggleSkipMode() {
    this.skipMode = !this.skipMode;
    return this.skipMode;
  }

  setOnStatusUpdate(callback) {
    this.onStatusUpdate = callback;
  }

  // Gate AI processing on an authority check. In multiplayer only the host may
  // run AI turns — every other client must wait for the host's pushes.
  setCanAct(callback) {
    this.canActCheck = callback;
  }

  // Re-checked BETWEEN AI actions too: a failover client must abandon an
  // in-progress AI turn the moment the real host comes back, or the two
  // clients interleave conflicting states (the V2.53 deployment-stuck bug).
  _hasAuthority() {
    return !this.canActCheck || this.canActCheck() === true;
  }

  setActionLog(actionLog) {
    this.actionLog = actionLog;
  }

  _updateStatus(message) {
    if (this.onStatusUpdate) {
      this.onStatusUpdate(message);
    }
    console.log('[AI]', message);
  }

  _logAction(type, data, player) {
    if (!this.actionLog || !player) return;
    // Draft, capital, purchase, and attack already went to games/{id}/events.
    // Newer AI lines stay on the device and out of the synced game doc.
    const fanOut = type === 'draft' || type === 'capital' || type === 'purchase' || type === 'attack';
    const write = fanOut
      ? (this.actionLog.log || this.actionLog.logLocal)
      : (this.actionLog.logLocal || this.actionLog.log);
    if (typeof write !== 'function') return;
    write.call(this.actionLog, type, { ...data, ai: true, color: player.color }, player);
  }

  _unitPhrase(units) {
    return (units || [])
      .filter((unit) => unit && (Number(unit.quantity) || 0) > 0)
      .map((unit) => `${unit.quantity} ${unit.type}`)
      .join(', ');
  }

  _lossPhrase(raw) {
    if (raw == null) return 'none';
    if (typeof raw === 'number') return raw > 0 ? String(raw) : 'none';
    const parts = Object.entries(raw)
      .filter(([, n]) => (Number(n) || 0) > 0)
      .map(([type, n]) => `${n} ${type}`);
    return parts.length ? parts.join(', ') : 'none';
  }

  _advancePhase(player) {
    const phase = this.gameState.getTurnPhaseName?.() || this.gameState.turnPhase || '';
    this.gameState.nextPhase();
    this._logAction('phase', {
      message: `${player.name}: ${phase}`,
      phase,
    }, player);
    this._notifyAction('nextPhase', {});
  }

  _logMove(player, kind, from, to, units, verb) {
    const unitStr = this._unitPhrase(units);
    this._logAction(kind, {
      message: `${player.name} ${verb} ${unitStr} from ${from} to ${to}`,
      from,
      to,
      units,
    }, player);
  }

  _logCombatResult(player, territory, result) {
    const events = (this.gameState.turnEvents || []).filter((ev) => (
      ev?.type === 'combat' && ev.territory === territory
    ));
    const ev = events[events.length - 1];
    const winnerName = result?.winner === 'attacker'
      ? player.name
      : (ev?.defender || 'Defender');
    const losses = ev
      ? ` ${player.name} lost ${this._lossPhrase(ev.attackerLosses)}. ${ev.defender || 'Defender'} lost ${this._lossPhrase(ev.defenderLosses)}.`
      : '';
    this._logAction('combat', {
      message: `Battle at ${territory}: ${winnerName} wins.${losses}`,
      territory,
      origin: territory,
      winner: winnerName,
      attacker: player.name,
      defender: ev?.defender || 'Defender',
      attackerLosses: ev?.attackerLosses,
      defenderLosses: ev?.defenderLosses,
      conquered: result?.winner === 'attacker',
    }, player);
  }

  // AI sea retreat uses the same legal zones as a human. An illegal
  // destination is refused. Nothing is offered when the list is empty.
  retreatSeaBattle(player, territory, destination) {
    const legal = this.gameState.getRetreatDestinations?.(territory) || [];
    if (!destination || !legal.includes(destination)) {
      return { success: false, error: 'Invalid retreat destination' };
    }
    const result = this.gameState.retreatToTerritory(territory, destination);
    if (result?.success) {
      this._logAction('retreat', {
        message: `${player.name} retreats from ${territory} to ${destination}`,
        from: territory,
        to: destination,
      }, player);
    }
    return result || { success: false };
  }

  _shouldRetreatSea(player, territory) {
    if (!this.gameState.territoryByName?.[territory]?.isWater) return false;
    const legal = this.gameState.getRetreatDestinations?.(territory) || [];
    if (!legal.length) return false;
    const units = this.gameState.units?.[territory] || [];
    const mine = units.filter((unit) => (
      unit.owner === player.id && !this.unitDefs?.[unit.type]?.isAir
    ));
    const theirs = units.filter((unit) => (
      unit.owner !== player.id
      && !this.gameState.areAllies?.(player.id, unit.owner)
      && !this.unitDefs?.[unit.type]?.isAir
    ));
    return this._calculatePower(mine, true) < this._calculatePower(theirs, false);
  }

  setGameState(gameState) {
    // Unsubscribe from old game state and drop a check that would read
    // isMultiplayer after Resign nulls the live state.
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
    if (this._checkTimeout) {
      clearTimeout(this._checkTimeout);
      this._checkTimeout = null;
    }

    this.gameState = gameState;
    if (!gameState) {
      this.aiPlayers = {};
      return;
    }
    this._initAIPlayers();

    // Subscribe to game state changes to auto-trigger AI
    this._unsubscribe = gameState.subscribe(() => {
      this._scheduleAICheck();
    });
  }

  // Schedule an AI check with debouncing
  _scheduleAICheck() {
    if (this._checkTimeout) {
      clearTimeout(this._checkTimeout);
    }
    // In a hidden tab run the check on a microtask instead of a throttled
    // timer, so AI turns keep flowing while the window is in the background
    if (typeof document !== 'undefined' && document.hidden) {
      this._checkTimeout = null;
      Promise.resolve().then(() => this.checkAndProcessAI());
      return;
    }
    this._checkTimeout = setTimeout(() => {
      this._checkTimeout = null;
      this.checkAndProcessAI();
    }, 100);
  }

  setUnitDefs(unitDefs) {
    this.unitDefs = unitDefs;
    // Also pass to game state for AI calculations
    if (this.gameState) {
      this.gameState.unitDefs = unitDefs;
    }
    // Update AI players
    for (const aiPlayer of Object.values(this.aiPlayers)) {
      aiPlayer.unitDefs = unitDefs;
    }
  }

  setOnAction(callback) {
    this.onAction = callback;
  }

  _initAIPlayers() {
    this.aiPlayers = {};
    if (!this.gameState?.players) return;

    for (const player of this.gameState.players) {
      if (player.isAI) {
        console.log('[AI] Initializing AI player:', player.id, 'difficulty:', player.aiDifficulty);
        const aiPlayer = new AIPlayer(
          this.gameState,
          player.id,
          this._seatLevel(player)
        );
        aiPlayer.unitDefs = this.unitDefs;
        this.aiPlayers[player.id] = aiPlayer;
      }
    }

    // Trigger initial check after a short delay
    setTimeout(() => this._scheduleAICheck(), 500);
  }

  // Check if current player is AI and process their turn
  async checkAndProcessAI() {
    if (this.isProcessing) return false;
    if (!this.gameState) return false;

    // Not authoritative (e.g. non-host multiplayer client) — never run AI turns
    if (this.canActCheck && !this.canActCheck()) return false;

    // Don't process during lobby phase
    if (this.gameState.phase === GAME_PHASES.LOBBY) return false;
    if (this.gameState.gameOver) return false;

    const currentPlayer = this.gameState.currentPlayer;
    if (!currentPlayer?.isAI) return false;

    const aiPlayer = this.aiPlayers[currentPlayer.id];
    if (!aiPlayer) {
      // AI player not initialized, try to create it
      console.log('[AI] Creating AIPlayer for', currentPlayer.id);
      const newAI = new AIPlayer(
        this.gameState,
        currentPlayer.id,
        this._seatLevel(currentPlayer)
      );
      newAI.unitDefs = this.unitDefs;
      this.aiPlayers[currentPlayer.id] = newAI;
    }

    this.isProcessing = true;
    this._updateStatus(`${currentPlayer.name} is thinking...`);
    const seatAtStart = currentPlayer.id;
    const progressBefore = this._aiProgressKey();

    try {
      await this._processAITurn(this.aiPlayers[currentPlayer.id], currentPlayer);
    } catch (err) {
      console.error('[AI] Error during AI turn:', err);
    }

    // A thrown phase, a battle that cannot hit, or a placement that cannot
    // legally finish must not leave the seat here. The turn ping never fires
    // until this client hands off.
    if (
      this._hasAuthority()
      && !this.gameState.gameOver
      && this.gameState.currentPlayer?.id === seatAtStart
      && this.gameState.currentPlayer?.isAI
      && this._aiProgressKey() === progressBefore
    ) {
      this._forceAiHandoff(this.gameState.currentPlayer);
    }

    this.isProcessing = false;

    // Schedule another check in case we need to continue
    this._scheduleAICheck();

    return true;
  }

  async _processAITurn(aiPlayer, player) {
    if (this.gameState?.gameOver) return;
    const phase = this.gameState.phase;
    const turnPhase = this.gameState.turnPhase;

    if (!this._hasAuthority()) return;

    // Handle different game phases
    if (phase === GAME_PHASES.TERRITORY_DRAFT) {
      await this._handleDraftPick(player);
    } else if (phase === GAME_PHASES.CAPITAL_PLACEMENT) {
      await this._handleCapitalPlacement(aiPlayer, player);
    } else if (phase === GAME_PHASES.UNIT_PLACEMENT) {
      await this._handleInitialPlacement(aiPlayer, player);
    } else if (phase === GAME_PHASES.PLAYING) {
      await this._handlePlayingPhase(aiPlayer, player, turnPhase);
    }
  }

  // ============================================
  // TERRITORY DRAFT
  // ============================================
  async _handleDraftPick(player) {
    this._updateStatus(`${player.name} is drafting a territory...`);
    const choice = this.gameState.chooseAiDraftTerritory(player.id);
    if (!choice) return;
    const ok = this.gameState.pickDraftTerritory(choice);
    if (ok !== true) return;
    this._updateStatus(`${player.name} drafts ${choice}`);
    this._logAction('draft', { message: `${player.name} drafted ${choice}`, territory: choice }, player);
    this._notifyAction('draftPick', { territory: choice });
  }

  // ============================================
  // CAPITAL PLACEMENT
  // ============================================
  async _handleCapitalPlacement(aiPlayer, player) {
    this._updateStatus(`${player.name} is choosing capital location...`);
    // No theatrical delay — human Confirm on this load must reach DEPLOY
    // when the other seat is AI (Skeptic V2.81.32 left CAPITAL).

    // Get owned territories
    const owned = this.gameState.territories
      .filter(t => !t.isWater && this.gameState.getOwner(t.name) === player.id)
      .map(t => t.name);

    if (owned.length === 0) return;

    // Prefer a territory at least two steps from capitals already placed.
    // If none exist, the pool is `owned` in today's order and the same
    // difficulty rules run on it.
    const existingCapitals = [];
    for (const [id, state] of Object.entries(this.gameState.playerState || {})) {
      if (id !== player.id && state?.capitalTerritory) {
        existingCapitals.push(state.capitalTerritory);
      }
    }
    const pool = capitalChoicePool(
      owned,
      existingCapitals,
      (name) => this.gameState.getConnections(name),
    );
    const knobs = this._seatKnobs(player);
    const choice = pickCapitalFromPool(pool, this._placementTier(aiPlayer, player), {
      connectionCount: (territory) => this.gameState.getConnections(territory).length,
      friendlyNeighborCount: (territory) => this.gameState.getConnections(territory)
        .filter((neighbor) => this.gameState.getOwner(neighbor) === player.id).length,
      random: Math.random,
      biasScore: knobs.capitalBias === 'none'
        ? null
        : (territory) => capitalBiasScore(knobs.capitalBias, this._capitalFacts(territory)),
    });
    if (!choice) return;

    this._updateStatus(`${player.name} places capital in ${choice}`);
    // placeCapital records the log line for this seat before the index moves.
    this.gameState.placeCapital(choice);
    this._notifyAction('placeCapital', { territory: choice });
  }

  // ============================================
  // INITIAL UNIT PLACEMENT (6 or 7 units per round)
  // ============================================
  async _handleInitialPlacement(aiPlayer, player) {
    this._updateStatus(`${player.name} is placing units...`);
    await this._delay(this._getActionDelay() / 2);

    const unitsToPlace = this.gameState.getUnitsToPlace(player.id);
    const totalRemaining = this.gameState.getTotalUnitsToPlace(player.id);

    if (totalRemaining === 0) {
      // No units left, finish placement round
      this.gameState.finishPlacementRound(this.unitDefs);
      this._notifyAction('finishPlacement', {});
      return;
    }

    // Get owned territories for land units
    const ownedLand = this.gameState.territories
      .filter(t => !t.isWater && this.gameState.getOwner(t.name) === player.id)
      .map(t => t.name);

    // Get adjacent sea zones for naval units
    const ownedSeas = this._getAdjacentSeaZones(player.id);

    // Place units this round (7 for final round, 6 otherwise)
    let placedThisRound = 0;
    const limit = this.gameState.getUnitsPerRoundLimit?.() || 6;
    const maxThisRound = Math.min(limit, totalRemaining);

    while (placedThisRound < maxThisRound) {
      // Authority may have shifted mid-turn (host returned) — stop immediately
      if (!this._hasAuthority()) return;

      // One illegal sea must not abandon the land still in the pool.
      // Try every open destination, then the next unit type.
      const pool = this._setupPlacementPool(player.id);
      let placed = false;
      for (const unit of pool) {
        if (!(unit.quantity > 0) || placed) continue;
        const def = this.unitDefs?.[unit.type];
        if (!def) continue;
        const spots = def.isSea
          ? ownedSeas.filter((sea) => this._setupSeaIsOpen(sea, player.id))
          : ownedLand;
        if (spots.length === 0) continue;
        const screened = this._seatKnobs(player).protectExpensiveUnits !== false
          ? orderPlacementSpots(this.gameState, player.id, unit.type, spots)
          : spots;
        const capital = this.gameState.playerState?.[player.id]?.capitalTerritory;
        const capitalNeedsDefense = !def.isSea
          && capital
          && this._seatKnobs(player).setupCapitalDefense !== false
          && capitalNeedsSetupDefense(this.gameState, player.id, capital, this.unitDefs).needed;
        const ordered = def.isSea
          ? screened
          : (capitalNeedsDefense
            ? [capital, ...screened]
            : [this._pickPlacementTerritory(screened, player.id, this._placementTier(aiPlayer, player)), ...screened]);
        for (const territory of ordered) {
          if (!territory) continue;
          const result = this.gameState.placeInitialUnit(territory, unit.type, this.unitDefs);
          if (result?.success) {
            placedThisRound++;
            placed = true;
            this._logAction('placement', {
              message: `${player.name} placed ${unit.type} in ${territory}`,
              unitType: unit.type,
              territory,
            }, player);
            await this._delay(150);
            this._notifyAction('placeUnit', { unitType: unit.type, territory });
            break;
          }
        }
      }
      if (!placed) break;
    }

    // Finish placement round after placing units. Leftover ships with
    // nowhere legal to go must not pin the seat on this round.
    await this._delay(300);
    if (!this._hasAuthority()) return;
    const done = this.gameState.finishPlacementRound(this.unitDefs);
    if (done?.ok === false && done.reason === 'not-ready') {
      this.gameState.finishPlacementRound(this.unitDefs, { allowNavalSkip: true });
    }
    this._notifyAction('finishPlacement', {});
  }

  // ============================================
  // PLAYING PHASE (all turn phases)
  // ============================================
  async _handlePlayingPhase(aiPlayer, player, turnPhase) {
    // Leftover setup turnPhase must never run tech / purchase / End Phase.
    if (this.gameState.phase !== GAME_PHASES.PLAYING) return;
    switch (turnPhase) {
      case TURN_PHASES.DEVELOP_TECH:
        await this._handleTechResearch(aiPlayer, player);
        break;
      case TURN_PHASES.PURCHASE:
        await this._handlePurchase(aiPlayer, player);
        break;
      case TURN_PHASES.COMBAT_MOVE:
        await this._handleCombatMove(aiPlayer, player);
        break;
      case TURN_PHASES.COMBAT:
        await this._handleCombat(aiPlayer, player);
        break;
      case TURN_PHASES.NON_COMBAT_MOVE:
        await this._handleNonCombatMove(aiPlayer, player);
        break;
      case TURN_PHASES.MOBILIZE:
        await this._handleMobilize(aiPlayer, player);
        break;
      case TURN_PHASES.COLLECT_INCOME:
        // Auto-handled by game state
        this._advancePhase(player);
        break;
      default:
        // Skip unknown phases
        this._advancePhase(player);
    }
  }

  // ============================================
  // TECH RESEARCH
  // ============================================
  async _handleTechResearch(aiPlayer, player) {
    if (this.gameState.gameOptions?.techAcquisition === 'buy'
      || this.gameState.gameOptions?.techAcquisition === 'none') {
      this._advancePhase(player);
      return;
    }
    this._updateStatus(`${player.name} considering technology research...`);
    await this._delay(this._getActionDelay() / 2);

    const ipcs = this.gameState.getIPCs(player.id);
    const availableTechs = this.gameState.getAvailableTechs?.(player.id, null) || [];
    let groupId = null;
    if (!this.gameState.mustRollTechDice?.(player.id)
      && this.gameState.hasRolledTechThisTurn?.(player.id)) {
      this._advancePhase(player);
      return;
    }
    if (battleSphereEnabled(this.gameState.gameOptions)) {
      const held = groupsWithCarriedTechTokens(this.gameState.playerTechs?.[player.id]);
      const preferred = preferredTechId(player?.aiSpecialization, availableTechs, this.gameState?.gameOptions);
      groupId = held[0] || groupIdForTech(preferred) || firstSelectableBattleSphereGroup(availableTechs);
      if (!groupId && !this.gameState.mustRollTechDice?.(player.id)) {
        this._advancePhase(player);
        return;
      }
    }

    // Decide whether to research based on difficulty and resources.
    // A specialization spends earlier only when its named tech is actually
    // in the list. A missing id leaves the difficulty rule alone.
    let diceCount = 0;
    const level = this._seatLevel(player, aiPlayer);
    const bias = techBias(player?.aiSpecialization, availableTechs, this.gameState?.gameOptions);
    if (availableTechs.length > 0 && ipcs >= 5) {
      if (bias.eager && ipcs >= 10) {
        const cap = level === 'easy' ? 2 : 3;
        diceCount = Math.min(cap, Math.floor(ipcs / 5));
      } else if ((level === 'hard' || level === 'hardest') && ipcs >= 15) {
        diceCount = Math.min(3, Math.floor(ipcs / 5));
      } else if (level === 'medium' && ipcs >= 20) {
        diceCount = Math.min(2, Math.floor(ipcs / 5));
      } else if (level === 'easy' && ipcs >= 30 && Math.random() > 0.5) {
        diceCount = 1;
      }
    }

    const carried = this.gameState.techTokensFor?.(player.id, groupId) || 0;
    if (diceCount > 0 || carried > 0 || this.gameState.mustRollTechDice?.(player.id)) {
      this._updateStatus(`${player.name} researching technology (${diceCount + carried} dice)...`);
      if (diceCount > 0 && groupId !== null) this.gameState.purchaseTechDice(player.id, diceCount, { groupId });
      else if (diceCount > 0) this.gameState.purchaseTechDice(player.id, diceCount);
      this._logAction('tech', {
        message: `${player.name} rolled ${diceCount + carried} tech dice`,
      }, player);
      await this._delay(500);

      const result = battleSphereEnabled(this.gameState.gameOptions) && this.gameState.rollAllTechDice
        ? this.gameState.rollAllTechDice(player.id)
        : this.gameState.rollTechDice(player.id, { groupId });
      if (Array.isArray(result?.assigned)) {
        const lines = result.lines?.length
          ? result.lines
          : result.assigned.map((pick) => `${player.name} researched ${techDisplayName(pick, this.gameState?.gameOptions)}`);
        for (const message of lines) {
          this._logAction('tech', { message, tech: message }, player);
          this._updateStatus(message);
        }
      }
      let picks = Array.isArray(result?.assigned) ? 0 : (result.picks ?? (result.success ? 1 : 0));
      while (picks > 0) {
        const next = this.gameState.getAvailableTechs?.(player.id) || [];
        if (next.length === 0) break;
        const pick = preferredTechId(player?.aiSpecialization, next, this.gameState?.gameOptions) || next[0];
        if (!this.gameState.hasTech?.(player.id, pick)) this.gameState.unlockTech(player.id, pick);
        const techName = techDisplayName(pick, this.gameState?.gameOptions);
        this._logAction('tech', {
          message: `${player.name} unlocked ${techName}`,
          tech: techName,
        }, player);
        this._updateStatus(`${player.name} unlocked ${techName}!`);
        picks -= 1;
      }
      await this._delay(300);
      let guard = 0;
      while (this.gameState.mustRollTechDice?.(player.id) && guard++ < 8) {
        const more = this.gameState.rollAllTechDice
          ? this.gameState.rollAllTechDice(player.id)
          : this.gameState.rollTechDice(player.id, { groupId });
        let extra = Array.isArray(more?.assigned) ? 0 : (more.picks ?? (more.success ? 1 : 0));
        while (extra > 0) {
          const next = this.gameState.getAvailableTechs?.(player.id) || [];
          if (!next.length) break;
          const pick = preferredTechId(player?.aiSpecialization, next, this.gameState?.gameOptions) || next[0];
          if (!this.gameState.hasTech?.(player.id, pick)) this.gameState.unlockTech(player.id, pick);
          extra -= 1;
        }
      }
    }

    this._advancePhase(player);
  }

  // ============================================
  // PURCHASE PHASE - Strategic
  // ============================================
  _maybeBuyDirectTech(player) {
    if (this.gameState.gameOptions?.techAcquisition !== 'buy') return;
    const level = this._seatLevel(player);
    const available = this.gameState.getAvailableTechs?.(player.id) || [];
    if (!available.length) return;
    const bias = techBias(player?.aiSpecialization, available, this.gameState?.gameOptions);
    if (level === 'easy' && !bias.eager) return;
    const ipcs = this.gameState.getIPCs(player.id);
    const reserve = bias.eager || level === 'hard' || level === 'hardest' ? 0 : 35;
    if (ipcs < DIRECT_TECH_IPC_COST + reserve) return;
    const pick = bias.pick || available[0];
    this.gameState.buyTech(player.id, pick);
    const techName = techDisplayName(pick, this.gameState?.gameOptions);
    this._logAction('tech', {
      message: `${player.name} bought ${techName}`,
      tech: techName,
    }, player);
  }

  _cashRequiredRiskCards(player) {
    let guard = 0;
    while (this.gameState.mustCashRiskCards?.(player.id) && guard < 8) {
      guard += 1;
      const result = this.gameState.tradeRiskCards(player.id);
      if (!result?.success) break;
      this._logAction('cards', {
        message: `${player.name} traded cards for ${result.ipcs || 0} IPCs`,
        value: result.ipcs || 0,
      }, player);
    }
  }

  async _handlePurchase(aiPlayer, player) {
    this._cashRequiredRiskCards(player);
    this._maybeBuyDirectTech(player);
    this._updateStatus(`${player.name} purchasing units...`);
    await this._delay(this._getActionDelay());

    if (this._seatKnobs(player).repairFactories !== false) {
      this.gameState.repairIfNothingCanBePlaced?.(player.id);
    }
    const ipcs = this.gameState.getIPCs(player.id);
    if (ipcs <= 0 || !this.unitDefs) {
      this._advancePhase(player);
      return;
    }

    const capital = this.gameState.playerState[player.id]?.capitalTerritory;
    if (!capital) {
      this._advancePhase(player);
      return;
    }

    // Get strategic analysis. Difficulty sets the ratios. Specialization
    // only tilts boats, the unit mix, and tech.
    const level = this._seatLevel(player, aiPlayer);
    const knobs = this._seatKnobs(player);
    const strategy = this._analyzeStrategicSituation(player.id, level);

    const capitalZone = this.gameState.territoryByName?.[capital];
    const landBridges = this.gameState.activeLandBridges?.();
    const islandStart = isIslandCapital(this.gameState.territoryByName, capital, landBridges);
    const landPath = this._hasLandPathToEnemy(player.id);
    // Harder and Hardest buy boats only when no land path reaches an enemy.
    // Easier and Medium keep today's island navy.
    const navalOn = navalUnitsEnabled(this.gameState?.gameOptions);
    const airOn = airUnitsEnabled(this.gameState?.gameOptions);
    const buyBoats = navalOn && islandStart && !strategy.threatenedCapital && !!capitalZone
      && !(knobs.boatsNeedNoLandPath && landPath);
    let remaining = ipcs;
    const purchased = [];

    // Island capitals (no land step, including land bridges) buy a
    // transport and an escort before a land army. Japan, the UK, and
    // Eire can walk, so they keep the normal purchase list.
    if (buyBoats) {
      const sea = adjacentSeas(this.gameState.territoryByName, capital)[0];
      const owned = this.gameState.getPlayerTerritories?.(player.id) || [];
      const factoryCost = this.unitDefs.factory?.cost || 0;
      const site = factoryCost > 0
        ? pickSecondaryFactorySite({
          territoryByName: this.gameState.territoryByName,
          capitalName: capital,
          ownedLands: owned,
          factoryAt: (name) => (this.gameState.units[name] || []).some((unit) => unit.type === 'factory'),
          friendlyAtStart: this.gameState.friendlyTerritoriesAtTurnStart,
          landBridges,
        })
        : null;
      const plan = planIslandNavyPurchases({
        ipcs: remaining,
        unitDefs: this.unitDefs,
        transportCount: countOwned(this.gameState.units, player.id, ['transport']),
        escortCount: countOwned(this.gameState.units, player.id, ['submarine', 'destroyer', 'cruiser', 'battleship', 'carrier']),
        threatened: false,
        reserve: site ? factoryCost : 0,
      });
      for (const buy of plan.buys) {
        const where = buy.placement === 'sea' ? sea : capital;
        if (!where) continue;
        for (let i = 0; i < buy.count; i++) {
          if (!this._queuePurchase(buy.unitType, where)) break;
          remaining -= this.unitDefs[buy.unitType]?.cost || 0;
          purchased.push(buy.unitType);
        }
      }
      if (site && remaining >= factoryCost) {
        const queued = this.gameState.addToPendingPurchases('factory', this.unitDefs, site);
        if (queued?.success !== false && this.gameState.pendingPurchases?.some((row) => row.type === 'factory' && row.owner === player.id)) {
          remaining -= factoryCost;
          purchased.push('factory');
        }
      }
    }

    // Defensive buys one submarine per unblocked land bridge around the
    // home continent. One submarine is enough to close a bridge.
    if (navalOn && knobs.specialization === 'infantry_man' && !strategy.threatenedCapital) {
      const plan = planDefensiveSubs({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        ipcs: remaining,
      });
      for (const buy of plan) {
        const where = buy.placement;
        if (!where) continue;
        for (let i = 0; i < buy.count; i++) {
          if (!this._queuePurchase(buy.unitType, where)) break;
          remaining -= this.unitDefs[buy.unitType]?.cost || 0;
          purchased.push(buy.unitType);
        }
      }
    }

    // Admiral buys navy from a sea-adjacent capital even when a land path
    // exists. A destroyer escorts each transport. Land buys follow unless
    // the island plan already spent the purse. Threatened capitals skip this.
    if (navalOn && knobs.preferBoats && !strategy.threatenedCapital && capitalZone) {
      const sea = admiralSeaZone(this.gameState, player.id)
        || adjacentSeas(this.gameState.territoryByName, capital)[0];
      if (sea && (!buyBoats || transportsLackDestroyer(this.gameState, player.id)
        || countOwned(this.gameState.units, player.id, ['transport']) < 1)) {
        const plan = planAdmiralNavyPurchases({
          ipcs: remaining,
          unitDefs: this.unitDefs,
          transportCount: countOwned(this.gameState.units, player.id, ['transport'])
            + purchased.filter((type) => type === 'transport').length,
          destroyerCount: countOwned(this.gameState.units, player.id, ['destroyer'])
            + purchased.filter((type) => type === 'destroyer').length,
          cruiserCount: countOwned(this.gameState.units, player.id, ['cruiser']),
          battleshipCount: countOwned(this.gameState.units, player.id, ['battleship']),
          threatened: false,
          reserve: 0,
        });
        for (const buy of plan.buys) {
          const where = buy.placement === 'sea' ? sea : capital;
          if (!where) continue;
          if (buyBoats && buy.placement !== 'sea') continue;
          for (let i = 0; i < buy.count; i++) {
            if (!this._queuePurchase(buy.unitType, where)) break;
            remaining -= this.unitDefs[buy.unitType]?.cost || 0;
            purchased.push(buy.unitType);
          }
        }
      }
    }

    // Determine purchase priorities based on strategic situation.
    // An island start already spent on navy; skip the continental list
    // unless the capital is threatened and the navy plan was skipped.
    const priorities = buyBoats
      ? []
      : tiltPurchasePriorities(
        this._getStrategicPurchasePriorities(level, strategy, player.id),
        knobs.specialization,
        {
          mechanized: mechanizedInfantryEnabled(this.gameState?.gameOptions),
          nukeUnit: knobs.specialization === 'rico' ? nukeUnitType(this.unitDefs) : null,
          gameOptions: this.gameState?.gameOptions,
          mobileArtillery: !!this.gameState.hasTech?.(player.id, 'mobileArtillery'),
          jets: !!this.gameState.hasTech?.(player.id, 'jets'),
          threatened: !!strategy.threatenedCapital,
        },
      );

    for (const { unitType, maxCount } of priorities) {
      const def = this.unitDefs[unitType];
      if (!def || def.cost > remaining) continue;
      if (!unitFamilyEnabled(this.gameState?.gameOptions, unitType, def)) continue;
      if (def.isSea) continue;
      // Off never lists this unit. On buys one only when a fighter or tank
      // is already on the board or was just purchased this phase.
      if (unitType === 'tacticalBomber') {
        if (!tacticalBombersEnabled(this.gameState?.gameOptions)) continue;
        if (this._pairingPartnerCount(player.id) < 1) continue;
      }
      if (unitType === MECHANIZED_INFANTRY && !mechanizedInfantryEnabled(this.gameState?.gameOptions)) {
        continue;
      }

      // Buy units up to max count
      let count = Math.min(maxCount, Math.floor(remaining / def.cost));

      for (let i = 0; i < count && remaining >= def.cost; i++) {
        if (!this._queuePurchase(unitType, capital)) break;
        remaining -= def.cost;
        purchased.push(unitType);
      }
    }

    // Bombardier still wants bombers when the island navy skipped the
    // land list. Infantry stay on the buy so the force is never bombers only.
    if (knobs.specialization === 'bombardier' && !strategy.threatenedCapital) {
      if (!bombardierHasInfantryFloor(this.gameState, player.id, this.gameState.pendingPurchases)) {
        const infantry = this.unitDefs?.infantry;
        while (infantry && remaining >= infantry.cost
          && purchased.filter((type) => type === 'infantry').length < 3) {
          if (!this._queuePurchase('infantry', capital)) break;
          remaining -= infantry.cost;
          purchased.push('infantry');
        }
      }
    }
    if (airOn && knobs.raidFactories && !strategy.threatenedCapital) {
      const bomber = this.unitDefs?.bomber;
      const infantryFloor = bombardierHasInfantryFloor(
        this.gameState, player.id, this.gameState.pendingPurchases,
      );
      if (infantryFloor && bomber) {
        while (remaining >= bomber.cost && purchased.filter((type) => type === 'bomber').length < 3) {
          if (!this._queuePurchase('bomber', capital)) break;
          remaining -= bomber.cost;
          purchased.push('bomber');
        }
      }
    }

    // Island starts skip the land list. One tactical bomber from what the
    // navy plan left, and only when a fighter or tank is already owned.
    if (airOn && tacticalBombersEnabled(this.gameState?.gameOptions)
      && islandStart
      && !strategy.threatenedCapital
      && this._pairingPartnerCount(player.id) > 0) {
      const tac = this.unitDefs.tacticalBomber;
      if (tac && remaining >= tac.cost) {
        if (this._queuePurchase('tacticalBomber', capital)) {
          remaining -= tac.cost;
          purchased.push('tacticalBomber');
        }
      }
    }

    // After the specialization list, keep buying infantry until five combat
    // units are queued or the purse and the factories cannot take another.
    const infantry = this.unitDefs?.infantry;
    const combatBought = () => purchased.filter((type) => type !== 'factory').length;
    while (infantry && remaining >= infantry.cost && combatBought() < 5) {
      if (!this._queuePurchase('infantry', capital)) break;
      remaining -= infantry.cost;
      purchased.push('infantry');
    }

    if (purchased.length > 0) {
      const summary = {};
      purchased.forEach(t => summary[t] = (summary[t] || 0) + 1);
      const unitStr = Object.entries(summary).map(([t, n]) => `${n} ${t}`).join(', ');
      this._logAction('purchase', { message: `${player.name} purchased ${unitStr}` }, player);
    }

    this._notifyAction('purchase', {});
    await this._delay(300);
    this._advancePhase(player);
  }

  // Get strategic purchase priorities based on game situation
  _getStrategicPurchasePriorities(difficulty, strategy, playerId) {
    const level = normalizeAiDifficulty(difficulty);
    const priorities = [];

    if (strategy.capitalLost) {
      priorities.push({ unitType: 'armour', maxCount: 4 });
      priorities.push({ unitType: 'infantry', maxCount: 4 });
      priorities.push({ unitType: 'fighter', maxCount: 1 });
    } else if (strategy.threatenedCapital && strategy.capitalDefenseNeeded > 0) {
      // Capital is threatened - buy defenders
      priorities.push({ unitType: 'infantry', maxCount: 6 }); // Cheap, good defense
      priorities.push({ unitType: 'artillery', maxCount: 2 }); // Support
      priorities.push({ unitType: 'fighter', maxCount: 1 }); // Air defense
    } else if (strategy.nearVictory) {
      // We're close to winning - buy offensive units
      priorities.push({ unitType: 'armour', maxCount: 4 }); // Fast, strong attack
      priorities.push({ unitType: 'fighter', maxCount: 2 }); // Air support
      priorities.push({ unitType: 'infantry', maxCount: 3 }); // Casualties
    } else if (strategy.enemyNearVictory) {
      // Enemy is close to winning - buy mixed units to attack/defend
      priorities.push({ unitType: 'armour', maxCount: 2 });
      priorities.push({ unitType: 'infantry', maxCount: 4 });
      priorities.push({ unitType: 'fighter', maxCount: 1 });
    } else {
      // Normal situation - use difficulty-based priorities
      if (level === 'hard' || level === 'hardest') {
        priorities.push({ unitType: 'armour', maxCount: 3 });
        priorities.push({ unitType: 'artillery', maxCount: 2 });
        priorities.push({ unitType: 'fighter', maxCount: 1 });
        priorities.push({ unitType: 'infantry', maxCount: 5 });
      } else if (level === 'easy') {
        priorities.push({ unitType: 'infantry', maxCount: 4 });
        priorities.push({ unitType: 'armour', maxCount: 1 });
      } else {
        priorities.push({ unitType: 'infantry', maxCount: 4 });
        priorities.push({ unitType: 'armour', maxCount: 2 });
        priorities.push({ unitType: 'artillery', maxCount: 2 });
      }
    }

    this._insertTacticalBomberPriority(priorities);
    this._insertMechanizedInfantryPriority(priorities);
    return priorities;
  }

  // A few mechanized infantry, next to the infantry row. No-op while the
  // option is off, so the purchase list stays today's.
  _insertMechanizedInfantryPriority(priorities) {
    if (!mechanizedInfantryEnabled(this.gameState?.gameOptions)) return;
    if (!priorities.length) return;
    const infantryAt = priorities.findIndex((row) => row.unitType === 'infantry');
    const at = infantryAt >= 0 ? infantryAt + 1 : priorities.length;
    priorities.splice(at, 0, { unitType: MECHANIZED_INFANTRY, maxCount: 2 });
  }

  // One tactical bomber, next to the fighter or tank it pairs with.
  // No-op while the option is off, so the purchase list stays today's.
  _insertTacticalBomberPriority(priorities) {
    if (!tacticalBombersEnabled(this.gameState?.gameOptions)) return;
    const fighterAt = priorities.findIndex((row) => row.unitType === 'fighter');
    const armourAt = priorities.findIndex((row) => row.unitType === 'armour');
    const anchor = fighterAt >= 0 ? fighterAt : armourAt;
    if (anchor < 0) return;
    priorities.splice(anchor + 1, 0, { unitType: 'tacticalBomber', maxCount: 1 });
  }

  // Fighters and tanks (catalog id armour), including cargo and carrier air.
  _pairingPartnerCount(playerId) {
    let total = 0;
    const add = (unit) => {
      if (!unit || unit.owner !== playerId) return;
      if (unit.type !== 'fighter' && unit.type !== 'armour') return;
      const raw = unit.quantity;
      const qty = raw == null ? 1 : Number(raw);
      if (qty > 0) total += qty;
    };
    for (const stack of Object.values(this.gameState?.units || {})) {
      for (const unit of stack || []) {
        add(unit);
        for (const air of unit.aircraft || []) add(air);
        for (const cargo of unit.cargo || []) add(cargo);
      }
    }
    // Queued this phase. They are not on the board until mobilize.
    for (const row of this.gameState?.pendingPurchases || []) {
      if (!row || row.owner !== playerId) continue;
      if (row.type !== 'fighter' && row.type !== 'armour') continue;
      const qty = Number(row.quantity) || 0;
      if (qty > 0) total += qty;
    }
    return total;
  }

  // ============================================
  // COMBAT MOVE - Strategic AI
  // ============================================
  async _handleCombatMove(aiPlayer, player) {
    this._updateStatus(`${player.name} planning attacks...`);
    await this._delay(this._getActionDelay());

    // Get strategic analysis. The seat's stored level is the only input.
    // Specialization adds a priority nudge and, for Bombardier, factory raids.
    const level = this._seatLevel(player, aiPlayer);
    const knobs = this._seatKnobs(player);
    const strategy = this._analyzeStrategicSituation(player.id, level);
    const denial = knobs.denyContinent ? this._denialTarget(player.id) : null;

    await this._raidFactories(player);
    await this._specializationCombatMoves(player);
    await this._projectIslandNavy(player, 'combat');

    const myCapital = this.gameState.playerState[player.id]?.capitalTerritory;
    this._strafeBattle = null;
    let attacksMade = 0;
    if (strategy.capitalLost && myCapital && knobs.recaptureCapital !== false) {
      attacksMade += await this._recaptureCapital(player, myCapital);
    } else if (knobs.defendCapital !== false) {
      attacksMade += await this._maybeStrafeCapital(player, strategy, myCapital);
    }

    // Adjacent land attacks only. Hardest does not search past this list.
    const attackTargets = this._evaluateAttackTargets(player.id, level, strategy, denial);

    // Sort by priority (highest first)
    attackTargets.sort((a, b) => b.priority - a.priority);

    // Execute attacks starting with highest priority
    let parkedDenial = false;
    const maxAttacks = strategy.capitalLost ? Math.max(knobs.attackCap, 8) : knobs.attackCap;

    for (const target of attackTargets) {
      if (attacksMade >= maxAttacks) break;
      if (target.priority <= 0) continue;
      if (strategy.capitalLost && attacksMade > 0 && target.territory !== myCapital) continue;
      if (this._strafeBattle && target.source === myCapital) continue;
      if (parkedDenial && denial && denial.lands.includes(target.territory) && target.territory !== denial.territory) {
        continue;
      }

      // Check if we still have enough units to attack
      const currentUnits = this._getAvailableAttackers(target.source, player.id);
      if (currentUnits.length === 0) continue;

      const attackPower = this._calculatePower(currentUnits, true);
      const defensePower = this._calculatePower(target.defenders, false);

      // Recalculate ratio in case units moved
      const ratio = attackPower / (defensePower || 0.5);
      const threshold = knobs.attackRatio;

      // Higher threshold if this would leave capital undefended
      const effectiveThreshold = target.leavesCapitalWeak ? threshold * 1.5 : threshold;
      const winsGame = captureWinsGame(this.gameState, player.id, target.territory);
      const takeFight = ratio >= effectiveThreshold || allowsLosingTrade(level, winsGame);

      if (takeFight) {
        // Collect units to attack
        let unitsToMove = [];
        let unitsCommitted = 0;

        for (const unit of currentUnits) {
          const def = this.unitDefs?.[unit.type];
          if (def && def.attack > 0) {
            // Leave at least 1 unit behind unless this is a capital attack.
            // Easier never empties its own capital.
            let qtyToMove = target.isEnemyCapital ? unit.quantity :
                             Math.max(1, unit.quantity - 1);
            if (knobs.keepCapitalGarrison && target.source === myCapital) {
              qtyToMove = Math.max(0, (unit.quantity || 0) - 1);
            }

            if (qtyToMove > 0) {
              unitsToMove.push({ type: unit.type, quantity: qtyToMove });
              unitsCommitted += qtyToMove;
            }
          }
        }

        if (knobs.specialization === 'bombardier') {
          unitsToMove = filterBomberCommitments(
            this.gameState, player.id, target.source, unitsToMove,
          );
          unitsCommitted = unitsToMove.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
        }
        if (knobs.protectExpensiveUnits !== false) {
          unitsToMove = filterMovesThatUnprotect(
            this.gameState, player.id, target.source, unitsToMove,
          );
          unitsCommitted = unitsToMove.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
        }

        if (knobs.specialization === 'blitzkrieg' && !target.isEnemyCapital) {
          const remaining = attackTargets.filter((row) => (
            row.source === target.source
            && row.territory !== target.territory
            && row.priority > 0
          )).length;
          unitsToMove = splitBlitzkriegCommitments(unitsToMove, {
            remainingTargets: remaining,
            defensePower,
            unitDefs: this.unitDefs,
          });
          unitsCommitted = unitsToMove.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
        }

        // Only attack if we're actually committing troops
        if (unitsToMove.length > 0 && unitsCommitted > 0) {
          this._updateStatus(`${player.name} attacking ${target.territory}...`);

          // Execute the move
          const moveResult = this.gameState.moveUnits(
            target.source,
            target.territory,
            unitsToMove,
            this.unitDefs
          );

          if (moveResult && moveResult.success !== false) {
            attacksMade++;
            if (denial && target.territory === denial.territory) parkedDenial = true;
            this._logAction('attack', {
              message: `${player.name} moved ${this._unitPhrase(unitsToMove)} from ${target.source} to ${target.territory}`,
              from: target.source,
              to: target.territory,
              units: unitsToMove,
            }, player);

            await this._delay(this.skipMode ? 100 : 300);
          }
        }
      }
    }

    if (knobs.specialization === 'blitzkrieg' && !strategy.capitalLost) {
      attacksMade += this._pairBlitzkriegSupport(player);
    }

    if (attacksMade === 0) {
      this._updateStatus(`${player.name} holds position...`);
    }

    this._notifyAction('combatMove', {});
    await this._delay(200);
    this._advancePhase(player);
  }

  // ============================================
  // STRATEGIC ANALYSIS
  // ============================================
  _analyzeStrategicSituation(playerId, difficulty) {
    const strategy = {
      myCapitals: 0,
      enemyCapitals: [],
      threatenedCapital: false,
      capitalLost: false,
      capitalDefenseNeeded: 0,
      strafeTarget: null,
      nearVictory: false,
      enemyNearVictory: null,
    };

    // Count capitals controlled
    const capitalControl = {};
    const capitalLocations = {};

    for (const [territory, state] of Object.entries(this.gameState.territoryState)) {
      if (state.isCapital) {
        const owner = state.owner;
        capitalControl[owner] = (capitalControl[owner] || 0) + 1;

        if (!capitalLocations[owner]) capitalLocations[owner] = [];
        capitalLocations[owner].push(territory);

        if (owner !== playerId) {
          strategy.enemyCapitals.push({
            territory,
            owner,
            originalOwner: this._getOriginalCapitalOwner(territory)
          });
        }
      }
    }

    strategy.myCapitals = capitalControl[playerId] || 0;

    // Purchase gear-up stays the existing signal. Hardest's losing trade
    // uses the live win instead (Classic capitals, or a Pacific city).
    if (strategy.myCapitals >= 2) {
      strategy.nearVictory = true;
    }

    for (const [enemyId, count] of Object.entries(capitalControl)) {
      if (enemyId !== playerId && count >= 2) {
        strategy.enemyNearVictory = enemyId;
      }
    }

    // Check if our capital is threatened. A large force one or two land
    // steps away also counts, on every difficulty.
    const myCapital = this.gameState.playerState[playerId]?.capitalTerritory;
    if (myCapital) {
      strategy.capitalLost = capitalIsLost(this.gameState, playerId, myCapital);
      const threats = this._getThreatsToTerritory(myCapital, playerId);
      const approach = capitalApproachThreats(
        this.gameState,
        playerId,
        myCapital,
        (units, attack) => this._calculatePower(units, attack),
      );
      strategy.threatenedCapital = !strategy.capitalLost
        && (threats.totalPower > 0 || approach.largeNearby);
      strategy.adjacentThreat = threats.totalPower;
      strategy.strafeTarget = strategy.capitalLost ? null : pickStrafeTarget(approach);

      // Match the force next door. Harder uses 1x. Easier and Medium
      // keep a 1.5x cushion. Neither is a fixed pile of units.
      const myDefenders = this._getTerritoryDefenders(myCapital, playerId);
      const myDefense = this._calculatePower(myDefenders, false);
      const multiplier = difficultyKnobs(difficulty).capitalThreatMultiplier;
      const pressure = Math.max(threats.totalPower, approach.largePower);
      strategy.capitalDefenseNeeded = strategy.capitalLost
        ? 0
        : Math.max(0, pressure * multiplier - myDefense);

      // Opening turn, including maps with fixed starting units and no
      // setup placement: buy the capital above the first-turn threat.
      const opening = (Number(this.gameState.round) || 1) <= 1;
      if (!strategy.capitalLost && opening && difficultyKnobs(difficulty).setupCapitalDefense !== false) {
        const setup = capitalNeedsSetupDefense(
          this.gameState, playerId, myCapital, this.unitDefs,
        );
        if (setup.needed) {
          strategy.threatenedCapital = true;
          // Keep the existing "match the force next door" gap when that
          // rule already asked for defenders. Fill only when it missed a
          // first-turn threat (air, 2-step tanks, opening thin capital).
          if (strategy.capitalDefenseNeeded <= 0) {
            strategy.capitalDefenseNeeded = Math.max(1, setup.threat - setup.defense);
          }
        }
      }
    }

    return strategy;
  }

  // Evaluate all potential attack targets with priority scores
  _evaluateAttackTargets(playerId, difficulty, strategy, denial = null) {
    const targets = [];
    const level = normalizeAiDifficulty(difficulty);
    const finish = difficultyKnobs(level).walkContinent && difficultyKnobs(level).claimContinents !== false
      ? this._finishableContinent(playerId, level)
      : null;

    const owned = this.gameState.territories
      .filter(t => !t.isWater && this.gameState.getOwner(t.name) === playerId);

    const myCapital = this.gameState.playerState[playerId]?.capitalTerritory;

    for (const territory of owned) {
      const attackers = this._getAvailableAttackers(territory.name, playerId);
      if (attackers.length === 0) continue;

      const myPower = this._calculatePower(attackers, true);
      const connections = this.gameState.getConnections(territory.name);

      for (const targetName of connections) {
        const targetOwner = this.gameState.getOwner(targetName);
        const targetTerritory = this.gameState.territories.find(t => t.name === targetName);

        if (targetTerritory?.isWater) continue;
        if (!targetOwner || targetOwner === playerId) continue;
        if (this.gameState.areAllies?.(playerId, targetOwner)) continue;

        const defenders = this.gameState.units[targetName] || [];
        const defensePower = this._calculatePower(defenders, false);

        // Base priority: power ratio
        let priority = (myPower / (defensePower || 0.5)) * 10;

        // Check if this is an enemy capital
        const isEnemyCapital = strategy.enemyCapitals.some(c => c.territory === targetName);
        const recapture = strategy.capitalLost && targetName === myCapital;

        // Priority bonuses
        if (recapture) {
          priority += 200;
        } else if (strategy.capitalLost) {
          priority -= 80;
        }
        if (isEnemyCapital) {
          priority += 50; // High priority to capture capitals

          // Even higher if we're near victory
          if (strategy.nearVictory) {
            priority += 30; // Go for the win!
          }
        }

        // Bonus for attacking an enemy who is near victory
        if (strategy.enemyNearVictory === targetOwner) {
          priority += 25; // Stop them from winning
        }

        // Bonus for weak targets (easy conquest)
        if (defensePower < 3) {
          priority += 15;
        }

        // Check if attacking from here leaves our capital weak
        let leavesCapitalWeak = false;
        if (territory.name === myCapital || this._isAdjacentTo(territory.name, myCapital)) {
          if (strategy.threatenedCapital) {
            priority -= 30; // Don't weaken capital defense
            leavesCapitalWeak = true;
          }
        }

        if (finish && finish.gap === targetName) priority += 40;
        if (!finish && this._continentProgressBonus(playerId, targetName)) priority += 18;
        if (denial && !denial.ownedByUs && denial.territory === targetName) priority += 35;
        if (normalizeAiSpecialization(this.gameState.getPlayer?.(playerId)?.aiSpecialization, this.gameState?.gameOptions) === 'infantry_man') {
          const defensive = defensiveAttackFacts(this.gameState, playerId, targetName);
          if (defensive.homeContinent) priority += 28;
          if (defensive.holdsContinent && denial && denial.territory === targetName) priority += 18;
        }
        if (strategy.strafeTarget && targetName === strategy.strafeTarget.territory && territory.name === myCapital) {
          priority += 60;
        }

        // Easier is less aggressive and a bit random. Medium takes the
        // best even fight with no jitter. Harder and Hardest do not roll.
        if (level === 'easy') {
          priority *= 0.7;
          priority += Math.random() * 20;
        } else if (level === 'hard' || level === 'hardest') {
          priority *= 1.2;
        }

        const seat = this.gameState.getPlayer?.(playerId);
        priority += attackPriorityBonus(seat?.aiSpecialization, {
          coastal: adjacentSeas(this.gameState.territoryByName, targetName).length > 0,
          defensePower,
          hasArmour: attackers.some((unit) => unit.type === 'armour' && (unit.quantity || 0) > 0),
          pairedSupport: attackers.some((unit) => (
            (unit.type === 'fighter' || unit.type === 'bomber' || unit.type === 'artillery')
            && (unit.quantity || 0) > 0
          )),
          factory: (this.gameState.units[targetName] || []).some((unit) => unit.type === 'factory'),
          factoryRange: territoryPutsBombersInFactoryRange(
            this.gameState,
            playerId,
            targetName,
            unitMoveRange(this.gameState, playerId, 'bomber', this.unitDefs?.bomber, 6)
              + (this.gameState.hasTech?.(playerId, 'longRangeAircraft') ? 2 : 0),
          ),
          isEnemyCapital,
          nukeReady: this._nukeReady(playerId),
          denial: !!(denial && denial.territory === targetName),
          ...defensiveAttackFacts(this.gameState, playerId, targetName),
        }, this.gameState?.gameOptions);

        targets.push({
          territory: targetName,
          source: territory.name,
          defenders,
          priority,
          isEnemyCapital,
          leavesCapitalWeak,
        });
      }
    }

    const seat = this.gameState.getPlayer?.(playerId);
    if (normalizeAiSpecialization(seat?.aiSpecialization, this.gameState?.gameOptions) === 'blitzkrieg') {
      const seen = new Set(targets.map((row) => `${row.source}>${row.territory}`));
      for (const hop of blitzkriegTwoMoveTargets(this.gameState, playerId, this.unitDefs)) {
        const key = `${hop.source}>${hop.territory}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const attackers = this._getAvailableAttackers(hop.source, playerId);
        const defenders = this.gameState.units[hop.territory] || [];
        const defensePower = this._calculatePower(defenders, false);
        const myPower = this._calculatePower(attackers, true);
        let priority = (myPower / (defensePower || 0.5)) * 10;
        if (defensePower < 3) priority += 15;
        priority += attackPriorityBonus(seat?.aiSpecialization, {
          defensePower,
          hasArmour: attackers.some((unit) => unit.type === 'armour' && (unit.quantity || 0) > 0),
          pairedSupport: true,
        }, this.gameState?.gameOptions);
        targets.push({
          territory: hop.territory,
          source: hop.source,
          defenders,
          priority,
          isEnemyCapital: strategy.enemyCapitals.some((row) => row.territory === hop.territory),
          leavesCapitalWeak: false,
        });
      }
    }

    return targets;
  }

  // Get available attacking units from a territory
  _getAvailableAttackers(territory, playerId) {
    const units = this.gameState.units[territory];
    if (!units) return [];

    return units.filter(u =>
      u.owner === playerId &&
      !u.moved &&
      this.unitDefs?.[u.type]?.attack > 0
    );
  }

  // Get defenders in a territory for a specific owner
  _getTerritoryDefenders(territory, playerId) {
    const units = this.gameState.units[territory];
    if (!units) return [];
    return units.filter(u => u.owner === playerId);
  }

  // Get threats to a territory from adjacent enemies
  _getThreatsToTerritory(territory, playerId) {
    const connections = this.gameState.getConnections(territory);
    let totalPower = 0;
    const threats = [];

    for (const conn of connections) {
      const owner = this.gameState.getOwner(conn);
      const isWater = this.gameState.territories.find(t => t.name === conn)?.isWater;

      if (owner && owner !== playerId && !isWater) {
        if (!this.gameState.areAllies?.(playerId, owner)) {
          const units = this.gameState.units[conn] || [];
          const power = this._calculatePower(units, true);
          if (power > 0) {
            totalPower += power;
            threats.push({ territory: conn, owner, power });
          }
        }
      }
    }

    return { totalPower, threats };
  }

  // Get the original owner of a capital territory
  _getOriginalCapitalOwner(territory) {
    for (const [playerId, state] of Object.entries(this.gameState.playerState)) {
      if (state.capitalTerritory === territory) {
        return playerId;
      }
    }
    return null;
  }

  // Check if two territories are adjacent
  _isAdjacentTo(territory1, territory2) {
    if (!territory1 || !territory2) return false;
    const connections = this.gameState.getConnections(territory1);
    return connections.includes(territory2);
  }

  // ============================================
  // COMBAT RESOLUTION
  // ============================================
  async _handleCombat(aiPlayer, player) {
    this._updateStatus(`${player.name} resolving combat...`);

    // AI does not choose raids. Anything already flagged (a human did) still resolves.
    while (this.gameState.raidQueue && this.gameState.raidQueue.length > 0) {
      const territory = this.gameState.raidQueue[0];
      this.gameState.resolveStrategicRaid(territory, this.unitDefs);
      await this._delay(this.skipMode ? 20 : 200);
    }

    // Auto-resolve all combats. A battle that never sets resolved used to
    // spin here forever, so the turn never ended and no turn ping was sent.
    let battles = 0;
    while (this.gameState.combatQueue && this.gameState.combatQueue.length > 0 && battles++ < 30) {
      const combat = this.gameState.combatQueue[0];
      this._updateStatus(`Battle for ${combat}...`);

      let safety = 100;
      let result = null;
      while (safety-- > 0) {
        result = this.gameState.resolveCombat(combat, this.unitDefs);
        if (!result || result.resolved) break;
        if (this._shouldStrafeRetreat(player, combat)) {
          const dest = this._strafeBattle?.capital;
          const retreated = this.retreatSeaBattle(player, combat, dest);
          if (retreated?.success) {
            result = { resolved: true, winner: 'defender', retreated: true, strafed: true };
            this._strafeBattle = null;
            break;
          }
        }
        if (this._shouldRetreatSea(player, combat)) {
          const dest = (this.gameState.getRetreatDestinations(combat) || [])[0];
          const retreated = this.retreatSeaBattle(player, combat, dest);
          if (retreated?.success) {
            result = { resolved: true, winner: 'defender', retreated: true };
            break;
          }
        }
        await this._delay(this.skipMode ? 20 : 200);
      }
      if (result?.resolved) this._logCombatResult(player, combat, result);

      if (this.gameState.combatQueue?.[0] === combat) {
        this.gameState.combatQueue = this.gameState.combatQueue.filter((name) => name !== combat);
        this.gameState._endBattle?.(combat);
      }

      await this._delay(this.skipMode ? 50 : 300);
    }

    this._notifyAction('combat', {});
    await this._delay(200);
    this._advancePhase(player);
  }

  // ============================================
  // NON-COMBAT MOVE - Strategic
  // ============================================
  async _handleNonCombatMove(aiPlayer, player) {
    this._updateStatus(`${player.name} repositioning units...`);
    await this._delay(this._getActionDelay() / 2);

    // Classic aircraft are still airborne after combat. Land them now,
    // inside non-combat, using the movement they have left.
    this.gameState.landAirDuringNonCombat?.(this.unitDefs);
    await this._specializationNonCombatMoves(player);

    // Get strategic analysis
    const level = this._seatLevel(player, aiPlayer);
    const knobs = difficultyKnobs(level);
    const strategy = this._analyzeStrategicSituation(player.id, level);
    const myCapital = this.gameState.playerState[player.id]?.capitalTerritory;
    const denial = knobs.denyContinent ? this._denialTarget(player.id) : null;
    const hold = denial?.ownedByUs ? denial.territory : null;

    if (strategy.capitalLost && myCapital && knobs.recaptureCapital !== false) {
      await this._walkTowardLostCapital(player.id, myCapital);
    }

    // Priority 1: Reinforce capital if threatened
    if (strategy.threatenedCapital && myCapital && knobs.defendCapital !== false) {
      await this._reinforceCapital(player.id, myCapital, strategy, hold);
    }

    // Harder and Hardest walk one step toward a continent they can finish.
    if (knobs.walkContinent && knobs.claimContinents !== false) {
      await this._walkTowardContinent(player.id, level);
    }

    // Priority 2: Move units toward enemy capitals if a real win is open
    if (strategy.nearVictory && strategy.enemyCapitals.length > 0 && level !== 'easy') {
      await this._advanceTowardCapitals(player.id, strategy, hold);
    }

    // Easier leaves the rest of the map thin. Medium and above still
    // reinforce a front.
    if (knobs.spreadToFront) {
      await this._reinforceFrontlines(player.id, level, hold);
    }

    // Island navy that still has cargo sails one sea toward an enemy coast.
    await this._projectIslandNavy(player, 'noncombat');

    if (knobs.protectExpensiveUnits !== false) {
      await this._protectExpensiveStacks(player, strategy, myCapital);
    }

    this._notifyAction('nonCombatMove', {});
    this._advancePhase(player);
  }

  async _protectExpensiveStacks(player, strategy, capital) {
    const threatened = !!(strategy?.threatenedCapital && capital);
    const refused = new Set();
    let guard = 0;
    while (guard++ < 32) {
      const plan = planProtectExpensiveStacks(this.gameState, player.id, {
        capital,
        capitalThreatened: threatened,
        exclude: refused,
      });
      if (!plan.length) break;
      let movedAny = false;
      for (const step of plan) {
        const moved = this.gameState.moveUnits(step.from, step.to, step.units, this.unitDefs);
        if (moved && moved.success !== false) {
          this._logMove(player, 'ncm', step.from, step.to, step.units, 'moved');
          movedAny = true;
          break;
        }
        refused.add(protectionMoveKey(step));
      }
      if (!movedAny && !plan.length) break;
      if (!movedAny && refused.size === 0) break;
      await this._delay(20);
    }
  }

  // Reinforce capital with nearby units
  async _reinforceCapital(playerId, capital, strategy, hold = null) {
    const connections = this.gameState.getConnections(capital);
    const capitalDefense = this._calculatePower(
      this._getTerritoryDefenders(capital, playerId), false
    );

    // Need more defense than threats
    const needed = strategy.capitalDefenseNeeded;
    if (needed <= 0) return;

    let reinforced = 0;

    for (const source of connections) {
      if (this.gameState.getOwner(source) !== playerId) continue;
      if (reinforced >= needed) break;

      if (source === hold) continue;
      const units = this.gameState.units[source] || [];
      const myUnits = units.filter(u => u.owner === playerId && !u.moved);

      // Leave at least 1 unit behind
      for (const unit of myUnits) {
        if (unit.quantity > 1) {
          const toMove = Math.min(unit.quantity - 1, Math.ceil(needed - reinforced));
          if (toMove > 0) {
            const def = this.unitDefs?.[unit.type];
            const result = this.gameState.moveUnits(
              source,
              capital,
              [{ type: unit.type, quantity: toMove }],
              this.unitDefs
            );
            if (result && result.success !== false) {
              reinforced += (def?.defense || 1) * toMove;
              const who = this.gameState.getPlayer?.(playerId) || this.gameState.players?.find((p) => p.id === playerId);
              if (who) {
                this._logMove(who, 'ncm', source, capital, [{ type: unit.type, quantity: toMove }], 'moved');
              }
            }
          }
        }
      }
    }

    if (reinforced > 0) {
      await this._delay(100);
    }
  }

  // Advance units toward enemy capitals when winning
  async _advanceTowardCapitals(playerId, strategy, hold = null) {
    // Find closest enemy capital
    const targetCapital = strategy.enemyCapitals[0];
    if (!targetCapital) return;

    const owned = this.gameState.territories
      .filter(t => !t.isWater && this.gameState.getOwner(t.name) === playerId);

    for (const territory of owned) {
      if (territory.name === hold) continue;
      const units = this.gameState.units[territory.name];
      if (!units || units.length <= 1) continue;

      const myUnits = units.filter(u => u.owner === playerId && !u.moved);
      if (myUnits.length === 0) continue;

      // Find path toward target capital
      const connections = this.gameState.getConnections(territory.name);
      const friendlyConnections = connections.filter(c =>
        this.gameState.getOwner(c) === playerId &&
        this._isCloserTo(c, targetCapital.territory, territory.name)
      );

      if (friendlyConnections.length > 0) {
        const destination = friendlyConnections[0];

        for (const unit of myUnits) {
          if (unit.quantity > 1) {
            const toMove = Math.floor(unit.quantity / 2);
            if (toMove > 0) {
              const moved = this.gameState.moveUnits(
                territory.name,
                destination,
                [{ type: unit.type, quantity: toMove }],
                this.unitDefs
              );
              if (moved && moved.success !== false) {
                const who = this.gameState.getPlayer?.(playerId) || this.gameState.players?.find((p) => p.id === playerId);
                if (who) {
                  this._logMove(who, 'ncm', territory.name, destination, [{ type: unit.type, quantity: toMove }], 'moved');
                }
              }
            }
          }
        }
        await this._delay(50);
      }
    }
  }

  // Reinforce frontline territories
  async _reinforceFrontlines(playerId, difficulty, hold = null) {
    const owned = this.gameState.territories
      .filter(t => !t.isWater && this.gameState.getOwner(t.name) === playerId);

    for (const territory of owned) {
      if (territory.name === hold) continue;
      const units = this.gameState.units[territory.name];
      if (!units || units.length === 0) continue;

      const myUnits = units.filter(u => u.owner === playerId && !u.moved);
      if (myUnits.length <= 1) continue;

      // Skip frontline territories - they don't need to send units away
      if (this._isFrontline(territory.name, playerId)) continue;

      // Find friendly frontline territories to reinforce
      const connections = this.gameState.getConnections(territory.name);
      for (const target of connections) {
        if (this.gameState.getOwner(target) !== playerId) continue;
        if (!this._isFrontline(target, playerId)) continue;

        const targetUnits = this.gameState.units[target] || [];
        const targetCount = targetUnits.filter(u => u.owner === playerId)
          .reduce((sum, u) => sum + u.quantity, 0);
        const sourceCount = myUnits.reduce((sum, u) => sum + u.quantity, 0);

        // Move half of excess units to frontline
        if (sourceCount > targetCount + 2) {
          const unitsToMove = [];
          for (const unit of myUnits) {
            if (unit.quantity > 1 && !unit.moved) {
              const toMove = Math.floor(unit.quantity / 2);
              if (toMove > 0) {
                unitsToMove.push({ type: unit.type, quantity: toMove });
              }
            }
          }

          if (unitsToMove.length > 0) {
            const moved = this.gameState.moveUnits(territory.name, target, unitsToMove, this.unitDefs);
            if (moved && moved.success !== false) {
              const who = this.gameState.getPlayer?.(playerId) || this.gameState.players?.find((p) => p.id === playerId);
              if (who) this._logMove(who, 'ncm', territory.name, target, unitsToMove, 'moved');
            }
            await this._delay(50);
          }
        }
      }
    }
  }

  // Check if territory A is closer to target than territory B
  _isCloserTo(a, target, b) {
    // Simple distance check using connections (BFS depth)
    const distA = this._getConnectionDistance(a, target);
    const distB = this._getConnectionDistance(b, target);
    return distA < distB;
  }

  // Get connection distance between two territories (simple BFS)
  _getConnectionDistance(from, to, maxDepth = 10) {
    if (from === to) return 0;

    const visited = new Set([from]);
    let queue = [from];
    let depth = 0;

    while (queue.length > 0 && depth < maxDepth) {
      depth++;
      const nextQueue = [];

      for (const current of queue) {
        const connections = this.gameState.getConnections(current);
        for (const conn of connections) {
          if (conn === to) return depth;
          if (!visited.has(conn)) {
            visited.add(conn);
            nextQueue.push(conn);
          }
        }
      }

      queue = nextQueue;
    }

    return maxDepth + 1; // Not found within max depth
  }

  // Load, sail, or unload one transport when the capital is an island.
  // Combat unloads onto an enemy coast. Non-combat only sails.
  async _projectIslandNavy(player, mode) {
    const capital = this.gameState.playerState[player.id]?.capitalTerritory;
    const island = isIslandCapital(this.gameState.territoryByName, capital, this.gameState.activeLandBridges?.());
    // Admiral sails and lands even when the capital is not an island.
    const knobs = this._seatKnobs(player);
    const preferBoats = knobs.preferBoats;
    const admiral = knobs.specialization === 'admiral';
    if (!island && !preferBoats) return;

    const enemyLand = (name) => {
      const owner = this.gameState.getOwner(name);
      return !!(owner && owner !== player.id && !this.gameState.areAllies?.(player.id, owner));
    };
    const emptyLand = (name) => {
      const stacks = this.gameState.units[name] || [];
      return !stacks.some((unit) => (
        unit
        && unit.owner !== player.id
        && !this.gameState.areAllies?.(player.id, unit.owner)
        && unit.type !== 'factory'
        && (Number(unit.quantity) || 0) > 0
      ));
    };
    const seaHostile = (name) => (this.gameState.units[name] || []).some((unit) => (
      unit
      && unit.owner !== player.id
      && !this.gameState.areAllies?.(player.id, unit.owner)
      && (Number(unit.quantity) || 0) > 0
    ));

    if (mode === 'combat') {
      const assault = admiral
        ? pickAdmiralAssault({
          territoryByName: this.gameState.territoryByName,
          units: this.gameState.units,
          playerId: player.id,
          enemyLand,
          unitDefs: this.unitDefs,
          allies: (owner) => this.gameState.areAllies?.(player.id, owner),
        })
        : pickIslandAssault({
          territoryByName: this.gameState.territoryByName,
          units: this.gameState.units,
          playerId: player.id,
          enemyLand,
          emptyLand,
        });
      if (assault) {
        const hulls = (this.gameState.units[assault.sea] || []).filter((unit) => (
          unit.type === 'transport' && unit.owner === player.id
        ));
        const cargo = (hulls[assault.transportIndex]?.cargo || []).map((unit) => ({
          type: unit.type,
          quantity: unit.quantity || 1,
        }));
        const dropped = this.gameState.unloadTransport(assault.sea, assault.transportIndex, assault.coast);
        if (dropped?.success !== false) {
          this._logAction('attack', {
            message: `${player.name} moved ${this._unitPhrase(cargo) || 'units'} from ${assault.sea} to ${assault.coast}`,
            from: assault.sea,
            to: assault.coast,
            units: cargo,
          }, player);
          return;
        }
      }
      const infantry = (this.gameState.units[capital] || [])
        .filter((unit) => unit.type === 'infantry' && unit.owner === player.id)
        .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
      const load = pickTransportLoad({
        territoryByName: this.gameState.territoryByName,
        capitalName: capital,
        infantryAtCapital: infantry,
        units: this.gameState.units,
        playerId: player.id,
        maxCargo: transportCargoLimits(this.gameState, player.id).maxUnits,
      });
      if (load) {
        const loaded = this.gameState.moveUnits(
          load.from,
          load.sea,
          [{ type: load.unitType, quantity: load.quantity }],
          this.unitDefs,
        );
        if (loaded && loaded.success !== false) {
          this._logMove(
            player,
            mode === 'combat' ? 'attack' : 'ncm',
            load.from,
            load.sea,
            [{ type: load.unitType, quantity: load.quantity }],
            'loaded',
          );
        }
      }
    }

    const sail = pickTransportSail({
      territoryByName: this.gameState.territoryByName,
      units: this.gameState.units,
      playerId: player.id,
      enemyLand,
      seaHostile,
    });
    if (sail && (mode === 'combat' || mode === 'noncombat')) {
      if (admiral && !destroyerInSea(this.gameState, player.id, sail.from)) {
        // Admiral does not sail a transport without a destroyer escort.
      } else {
        const sailed = this.gameState.moveUnits(sail.from, sail.to, [{ type: 'transport', quantity: 1 }], this.unitDefs);
        if (sailed && sailed.success !== false) {
          this._logMove(player, mode === 'combat' ? 'attack' : 'ncm', sail.from, sail.to, [{ type: 'transport', quantity: 1 }], 'sailed');
          if (admiral && destroyerInSea(this.gameState, player.id, sail.from)) {
            const escort = this.gameState.moveUnits(
              sail.from, sail.to, [{ type: 'destroyer', quantity: 1 }], this.unitDefs,
            );
            if (escort && escort.success !== false) {
              this._logMove(player, mode === 'combat' ? 'attack' : 'ncm', sail.from, sail.to, [{ type: 'destroyer', quantity: 1 }], 'escorted');
            }
          }
        }
      }
    }
  }

  _applyNavyMoves(player, moves, kind) {
    let moved = 0;
    for (const row of moves || []) {
      const result = this.gameState.moveUnits(
        row.from,
        row.to || row.sea,
        [{ type: row.type, quantity: row.quantity || 1 }],
        this.unitDefs,
      );
      if (result && result.success !== false) {
        moved += 1;
        this._logMove(player, kind, row.from, row.to || row.sea, [{ type: row.type, quantity: row.quantity || 1 }], 'moved');
      }
    }
    return moved;
  }

  _pairBlitzkriegSupport(player) {
    const orders = planBlitzkriegSupport({
      gameState: this.gameState,
      playerId: player.id,
      unitDefs: this.unitDefs,
      jets: !!this.gameState.hasTech?.(player.id, 'jets'),
      mobileArtillery: !!this.gameState.hasTech?.(player.id, 'mobileArtillery'),
    });
    let joined = 0;
    for (const row of orders) {
      const moved = this.gameState.moveUnits(
        row.from,
        row.to,
        [{ type: row.type, quantity: row.quantity || 1 }],
        this.unitDefs,
      );
      if (moved && moved.success !== false) {
        joined += 1;
        this._logAction('attack', {
          message: `${player.name} moved ${this._unitPhrase([{ type: row.type, quantity: row.quantity || 1 }])} from ${row.from} to ${row.to}`,
          from: row.from,
          to: row.to,
          units: [{ type: row.type, quantity: row.quantity || 1 }],
        }, player);
      }
    }
    return joined;
  }

  async _specializationCombatMoves(player) {
    const knobs = this._seatKnobs(player);
    const strategy = this._analyzeStrategicSituation(player.id, this._seatLevel(player));
    if (strategy.capitalLost) return;
    if (knobs.specialization === 'admiral' || knobs.specialization === 'bombardier') {
      const airTypes = knobs.specialization === 'bombardier'
        ? ['bomber']
        : ['fighter', 'bomber', 'tacticalBomber'];
      const fleet = planFleetAttack({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        airTypes,
      });
      if (fleet) {
        this._applyNavyMoves(player, fleet.cheap.map((row) => ({ ...row, to: fleet.sea })), 'attack');
        this._applyNavyMoves(player, fleet.air.map((row) => ({ ...row, to: fleet.sea })), 'attack');
      }
    }
    if (knobs.specialization === 'admiral') {
      const escort = planDestroyerEscort({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        combat: true,
      });
      if (escort) {
        this._applyNavyMoves(player, escort.movers.map((row) => ({ ...row, to: escort.sea })), 'attack');
      }
      const block = planLandBridgeBlock({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        combat: true,
      });
      if (block) {
        this._applyNavyMoves(player, block.movers.slice(0, 1).map((row) => ({ ...row, to: block.zone })), 'attack');
      }
    }
    if (knobs.specialization === 'infantry_man') {
      const block = planDefensiveBridgeBlock({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        combat: true,
      });
      if (block) {
        this._applyNavyMoves(player, block.movers.slice(0, 1).map((row) => ({ ...row, to: block.zone })), 'attack');
      }
    }
  }

  async _specializationNonCombatMoves(player) {
    const knobs = this._seatKnobs(player);
    if (knobs.specialization === 'admiral') {
      const escort = planDestroyerEscort({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        combat: false,
      });
      if (escort) {
        this._applyNavyMoves(player, escort.movers.map((row) => ({ ...row, to: escort.sea })), 'ncm');
      }
      const block = planLandBridgeBlock({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        combat: false,
      });
      if (block) {
        this._applyNavyMoves(player, block.movers.slice(0, 1).map((row) => ({ ...row, to: block.zone })), 'ncm');
      }
    }
    if (knobs.specialization === 'infantry_man') {
      const block = planDefensiveBridgeBlock({
        gameState: this.gameState,
        playerId: player.id,
        unitDefs: this.unitDefs,
        combat: false,
      });
      if (block) {
        this._applyNavyMoves(player, block.movers.slice(0, 1).map((row) => ({ ...row, to: block.zone })), 'ncm');
      }
      if (holdsContinent(this.gameState, player.id)) {
        for (const step of planDefensiveHoldMoves({ gameState: this.gameState, playerId: player.id })) {
          const moved = this.gameState.moveUnits(step.from, step.to, step.units, this.unitDefs);
          if (moved && moved.success !== false) {
            this._logMove(player, 'ncm', step.from, step.to, step.units, 'moved');
          }
        }
      }
    }
    if (knobs.specialization === 'bombardier') {
      const guard = planBomberGuard({ gameState: this.gameState, playerId: player.id });
      if (guard?.from && guard?.to) {
        const moved = this.gameState.moveUnits(
          guard.from, guard.to, [{ type: 'infantry', quantity: guard.quantity || 1 }], this.unitDefs,
        );
        if (moved && moved.success !== false) {
          this._logMove(player, 'ncm', guard.from, guard.to, [{ type: 'infantry', quantity: guard.quantity || 1 }], 'moved');
        }
      } else if (guard?.flyFrom && guard?.flyTo) {
        const flown = this.gameState.moveUnits(
          guard.flyFrom, guard.flyTo, [{ type: 'bomber', quantity: guard.quantity || 1 }], this.unitDefs,
        );
        if (flown && flown.success !== false) {
          this._logMove(player, 'ncm', guard.flyFrom, guard.flyTo, [{ type: 'bomber', quantity: guard.quantity || 1 }], 'moved');
        }
      }
    }
  }

  _refundPending(playerId, unitType) {
    const ipcBefore = this.gameState._ledgerIpc
      ? { ...this.gameState._ledgerIpc }
      : null;
    const rows = (this.gameState.pendingPurchases || []).filter((row) => row.owner === playerId && row.type === unitType);
    for (const row of rows) {
      const refund = (Number(row.cost) || 0) * (Number(row.quantity) || 0);
      if (this.gameState.playerState?.[playerId]) {
        this.gameState.playerState[playerId].ipcs += refund;
      }
    }
    this.gameState.pendingPurchases = (this.gameState.pendingPurchases || [])
      .filter((row) => !(row.owner === playerId && row.type === unitType));
    this.gameState._emitLedger?.('purchase', {
      playerId,
      ipcBefore,
      payload: { action: 'refundPending', unitType },
    });
  }

  // ============================================
  // MOBILIZE (place purchased units)
  // ============================================
  _queuePurchase(unitType, territory) {
    const result = this.gameState.addToPendingPurchases(unitType, this.unitDefs, territory || null);
    return !!(result && result.success);
  }

  _mobilizeWhere(player, row) {
    const def = this.unitDefs?.[row.type];
    if (!def) return null;
    const capital = this.gameState.playerState[player.id]?.capitalTerritory || null;
    const seas = [...(this.gameState._getValidNavalPlacementZones?.(player.id) || [])];
    const started = this.gameState.factoriesAtTurnStart;
    const landFactories = (started instanceof Set && started.size > 0)
      ? [...started]
      : (this.gameState._getFactoryTerritories?.(player.id) || []);
    if (def.isSea) {
      const ordered = row.territory && seas.includes(row.territory)
        ? [row.territory, ...seas.filter((name) => name !== row.territory)]
        : seas;
      return this._seatKnobs(player).protectExpensiveUnits !== false
        ? orderPlacementSpots(this.gameState, player.id, row.type, ordered)
        : ordered;
    }
    if (def.isBuilding) return row.territory ? [row.territory] : [];
    const preferred = (row.territory && landFactories.includes(row.territory))
      ? row.territory
      : (landFactories.includes(capital) ? capital : landFactories[0]);
    const spots = preferred
      ? [preferred, ...landFactories.filter((name) => name !== preferred)]
      : landFactories;
    return this._seatKnobs(player).protectExpensiveUnits !== false
      ? orderPlacementSpots(this.gameState, player.id, row.type, spots)
      : (preferred ? [preferred] : []);
  }

  async _handleMobilize(aiPlayer, player) {
    this._updateStatus(`${player.name} mobilizing units...`);
    await this._delay(this._getActionDelay() / 2);

    // Same placement rules as a human: sea to a factory sea zone, land and
    // air onto a factory territory. Nothing loads onto a transport here.
    const pending = (this.gameState.pendingPurchases || [])
      .filter((row) => row.owner === player.id && (row.quantity || 0) > 0);
    for (const row of pending) {
      const qty = row.quantity || 0;
      for (let i = 0; i < qty; i++) {
        const choices = this._mobilizeWhere(player, row) || [];
        let placed = null;
        for (const where of choices) {
          placed = this.gameState.mobilizeUnit(row.type, where, this.unitDefs);
          if (placed?.success) {
            this._logAction('mobilize', {
              message: `${player.name} deployed 1 ${row.type} to ${where}`,
              territory: where,
              units: [{ type: row.type, quantity: 1 }],
            }, player);
            break;
          }
        }
        if (!placed?.success) {
          this._refundPending(player.id, row.type);
          break;
        }
      }
    }

    this._notifyAction('mobilize', {});
    this._advancePhase(player);
  }

  // ============================================
  // HELPER METHODS
  // ============================================
  _calculatePower(units, isAttack) {
    if (!units || !this.unitDefs) return 0;
    let power = 0;
    for (const unit of units) {
      const def = this.unitDefs[unit.type];
      if (!def) continue;
      power += (isAttack ? def.attack : def.defense) * (unit.quantity || 1);
    }
    return power;
  }


  _setupPlacementPool(playerId) {
    const pool = [...(this.gameState.getUnitsToPlace(playerId) || [])];
    const capital = this.gameState.playerState?.[playerId]?.capitalTerritory;
    const player = this.gameState.getPlayer?.(playerId);
    if (!capital || this._seatKnobs(player).setupCapitalDefense === false) return pool;
    const need = capitalNeedsSetupDefense(this.gameState, playerId, capital, this.unitDefs);
    if (!need.needed) return pool;
    return pool.sort((a, b) => {
      const da = this.unitDefs?.[a.type];
      const db = this.unitDefs?.[b.type];
      const seaA = da?.isSea ? 1 : 0;
      const seaB = db?.isSea ? 1 : 0;
      if (seaA !== seaB) return seaA - seaB;
      return (Number(db?.defense) || 0) - (Number(da?.defense) || 0);
    });
  }

  _pickPlacementTerritory(territories, playerId, difficulty) {
    const myCapital = this.gameState.playerState[playerId]?.capitalTerritory;
    const player = this.gameState.getPlayer?.(playerId)
      || this.gameState.players?.find((row) => row.id === playerId);
    if (
      myCapital
      && territories.includes(myCapital)
      && this._seatKnobs(player).setupCapitalDefense !== false
    ) {
      const need = capitalNeedsSetupDefense(this.gameState, playerId, myCapital, this.unitDefs);
      if (need.needed) return myCapital;
    }

    // Score each territory based on strategic value
    const scored = territories.map(t => {
      let score = 0;

      // Highest priority: own capital (concentrate defense)
      if (t === myCapital) {
        score += 100;
      }

      // High priority: adjacent to own capital
      if (myCapital && this._isAdjacentTo(t, myCapital)) {
        score += 60;
      }

      // High priority: adjacent to enemy capitals (offensive position)
      const adjacentToEnemyCapital = this._isAdjacentToEnemyCapital(t, playerId);
      if (adjacentToEnemyCapital) {
        score += 80;
      }

      // Medium priority: frontline territories
      if (this._isFrontline(t, playerId)) {
        score += 30;
      }

      // Lower priority: territories with many connections (strategic)
      const connections = this.gameState.getConnections(t);
      score += connections.length * 2;

      // Penalty for territories far from any frontline
      if (!this._isFrontline(t, playerId) && !this._isAdjacentTo(t, myCapital)) {
        score -= 20;
      }

      return { territory: t, score };
    });

    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);

    const tier = normalizeAiDifficulty(difficulty);
    if (tier === 'hard' || tier === 'hardest') {
      // Hard AI: always pick best or second best
      const topChoices = scored.slice(0, 2);
      return topChoices[Math.floor(Math.random() * topChoices.length)].territory;
    } else if (tier === 'medium') {
      // Medium AI: pick from top 4
      const topChoices = scored.slice(0, Math.min(4, scored.length));
      return topChoices[Math.floor(Math.random() * topChoices.length)].territory;
    } else {
      // Easy AI: pick from top half, with some randomness
      const topHalf = scored.slice(0, Math.max(1, Math.floor(scored.length / 2)));
      return topHalf[Math.floor(Math.random() * topHalf.length)].territory;
    }
  }

  // Check if territory is adjacent to any enemy capital
  _isAdjacentToEnemyCapital(territory, playerId) {
    const connections = this.gameState.getConnections(territory);
    for (const conn of connections) {
      // Check if this connection is someone else's capital
      for (const [pId, pState] of Object.entries(this.gameState.playerState)) {
        if (pId !== playerId && pState.capitalTerritory === conn) {
          return true;
        }
      }
    }
    return false;
  }

  _findCentralTerritory(territories, playerId) {
    let best = territories[0];
    let bestScore = 0;

    for (const t of territories) {
      const connections = this.gameState.getConnections(t);
      const friendlyNeighbors = connections.filter(c =>
        this.gameState.getOwner(c) === playerId
      ).length;
      if (friendlyNeighbors > bestScore) {
        bestScore = friendlyNeighbors;
        best = t;
      }
    }
    return best;
  }

  // Bombardier sends bombers on a factory raid before the land attacks.
  // Other specializations, and a tree with no bomber, do nothing.
  async _raidFactories(player) {
    if (!this._seatKnobs(player).raidFactories) return;
    const range = unitMoveRange(this.gameState, player.id, 'bomber', this.unitDefs?.bomber, 6)
      + (this.gameState.hasTech?.(player.id, 'longRangeAircraft') ? 2 : 0);
    const factories = [];
    for (const territory of this.gameState.territories || []) {
      if (territory.isWater) continue;
      const stacks = this.gameState.units[territory.name] || [];
      const factory = stacks.some((unit) => unit.type === 'factory' && (unit.quantity || 0) > 0);
      if (!factory) continue;
      const owner = this.gameState.getOwner(territory.name);
      if (!owner || owner === player.id || this.gameState.areAllies?.(player.id, owner)) continue;
      factories.push(territory.name);
    }
    if (!factories.length) return;
    for (const [from, stacks] of Object.entries(this.gameState.units || {})) {
      const bombers = (stacks || []).filter((unit) => (
        unit.owner === player.id && unit.type === 'bomber' && !unit.moved && (unit.quantity || 0) > 0
      ));
      if (!bombers.length) continue;
      const qty = bombers.reduce((sum, unit) => sum + (unit.quantity || 0), 0);
      let target = null;
      for (const name of factories) {
        if (this.gameState.canAirUnitReach?.(from, name, range)) {
          target = name;
          break;
        }
      }
      if (!target) continue;
      const raided = this.gameState.moveUnits(
        from,
        target,
        [{ type: 'bomber', quantity: qty }],
        this.unitDefs,
        { raid: true },
      );
      if (raided && raided.success !== false) {
        this._logMove(player, 'attack', from, target, [{ type: 'bomber', quantity: qty }], 'raids with');
      }
    }
  }

  _nukeReady(playerId) {
    const player = this.gameState.getPlayer?.(playerId);
    if (this._seatKnobs(player).attackBias !== 'nuke') return false;
    const unlocked = this.gameState.playerTechs?.[playerId]?.unlockedTechs || [];
    return NUKE_TECH_CANDIDATES.some((id) => unlocked.includes(id));
  }

  _capitalFacts(name) {
    const byName = this.gameState.territoryByName || {};
    const bridges = this.gameState.activeLandBridges?.();
    return capitalPlacementFacts(name, {
      territoryByName: byName,
      landNeighbors: (next) => landMoveTargets(byName, next, bridges),
      allNeighbors: (next) => this.gameState.getConnections?.(next) || byName[next]?.connections || [],
    });
  }

  // Difficulty knobs, plus the specialization flags. Balanced adds none.
  _seatKnobs(player) {
    return layeredKnobs(
      this._seatLevel(player),
      player?.aiSpecialization,
      this.gameState?.gameOptions,
    );
  }

  // The seat field is the level. Saved easy / medium / hard stay those ids.
  _seatLevel(player, aiPlayer = null) {
    let level = normalizeAiDifficulty(player?.aiDifficulty ?? aiPlayer?.difficulty);
    if (level === 'human') level = 'medium';
    if (aiPlayer) aiPlayer.difficulty = level;
    if (player?.isAI) player.aiDifficulty = level;
    return level;
  }

  // Capital spacing only knows easy, medium, and hard. Hardest places like Harder.
  _placementTier(aiPlayer, player) {
    const level = this._seatLevel(player, aiPlayer);
    return level === 'hardest' ? 'hard' : level;
  }

  _landNeighbors(name) {
    return (this.gameState.getConnections(name) || []).filter((next) => {
      const territory = this.gameState.territoryByName?.[next];
      return !!(territory && !territory.isWater);
    });
  }

  // True when owned land can step to enemy land. Water does not count.
  _hasLandPathToEnemy(playerId) {
    const queue = [];
    for (const [name, state] of Object.entries(this.gameState.territoryState || {})) {
      if (state?.owner !== playerId) continue;
      if (this.gameState.territoryByName?.[name]?.isWater) continue;
      queue.push(name);
    }
    const seen = new Set();
    while (queue.length) {
      const name = queue.shift();
      if (seen.has(name)) continue;
      seen.add(name);
      for (const next of this._landNeighbors(name)) {
        const owner = this.gameState.getOwner(next);
        if (owner && owner !== playerId && !this.gameState.areAllies?.(playerId, owner)) return true;
        if (owner === playerId) queue.push(next);
      }
    }
    return false;
  }

  _continentLands(continent) {
    return (continent?.territories || []).filter((name) => {
      const territory = this.gameState.territoryByName?.[name];
      return !!(territory && !territory.isWater);
    });
  }

  _commitAttack(player, from, to, unitsToMove) {
    if (!unitsToMove.length) return false;
    this._updateStatus(`${player.name} attacking ${to}...`);
    const moveResult = this.gameState.moveUnits(from, to, unitsToMove, this.unitDefs);
    if (!(moveResult && moveResult.success !== false)) return false;
    this._logAction('attack', {
      message: `${player.name} moved ${this._unitPhrase(unitsToMove)} from ${from} to ${to}`,
      from,
      to,
      units: unitsToMove,
    }, player);
    return true;
  }

  _allAttackOrders(units) {
    const orders = [];
    for (const unit of units || []) {
      const def = this.unitDefs?.[unit.type];
      if (!def || !(def.attack > 0) || !(unit.quantity > 0)) continue;
      orders.push({ type: unit.type, quantity: unit.quantity });
    }
    return orders;
  }

  async _recaptureCapital(player, capital) {
    let attacks = 0;
    const sources = this._landNeighbors(capital).filter((name) => (
      this.gameState.getOwner(name) === player.id
    ));
    for (const source of sources) {
      const orders = this._allAttackOrders(this._getAvailableAttackers(source, player.id));
      if (!orders.length) continue;
      if (this._commitAttack(player, source, capital, orders)) {
        attacks += 1;
        await this._delay(this.skipMode ? 100 : 300);
      }
    }
    return attacks;
  }

  async _maybeStrafeCapital(player, strategy, capital) {
    const target = strategy?.strafeTarget;
    if (!capital || !target?.territory) return 0;
    if (!this._isAdjacentTo(capital, target.territory)) return 0;
    const attackers = this._getAvailableAttackers(capital, player.id);
    const orders = this._allAttackOrders(attackers);
    const capitalPower = this._calculatePower(attackers, true);
    const defenders = this.gameState.units[target.territory] || [];
    const enemyPower = this._calculatePower(defenders, false);
    if (!strafeIsLegal({
      capitalPower,
      enemyPower,
      canRetreatToCapital: true,
    })) return 0;
    if (!this._commitAttack(player, capital, target.territory, orders)) return 0;
    this._strafeBattle = { territory: target.territory, capital, playerId: player.id };
    await this._delay(this.skipMode ? 100 : 300);
    return 1;
  }

  _shouldStrafeRetreat(player, combat) {
    const plan = this._strafeBattle;
    if (!plan || plan.playerId !== player.id || plan.territory !== combat) return false;
    if (this.gameState.territoryByName?.[combat]?.isWater) return false;
    const round = this.gameState._combatRoundsTracker?.[combat] || 0;
    if (round < 1) return false;
    const legal = this.gameState.getRetreatDestinations?.(combat) || [];
    return legal.includes(plan.capital);
  }

  async _walkTowardLostCapital(playerId, capital) {
    const owned = (this.gameState.territories || [])
      .filter((row) => !row.isWater && this.gameState.getOwner(row.name) === playerId);
    for (const territory of owned) {
      const here = this._landNeighbors(territory.name);
      if (here.includes(capital)) continue;
      const toward = here.find((name) => (
        this.gameState.getOwner(name) === playerId
        && this._landNeighbors(name).includes(capital)
      ));
      if (!toward) continue;
      const orders = [];
      for (const unit of this.gameState.units[territory.name] || []) {
        if (unit.owner !== playerId || unit.moved) continue;
        const def = this.unitDefs?.[unit.type];
        if (!def || !(def.attack > 0) || !(unit.quantity > 0)) continue;
        orders.push({ type: unit.type, quantity: unit.quantity });
      }
      if (!orders.length) continue;
      const moved = this.gameState.moveUnits(territory.name, toward, orders, this.unitDefs);
      if (moved && moved.success !== false) {
        const who = this.gameState.getPlayer?.(playerId);
        if (who) this._logMove(who, 'ncm', territory.name, toward, orders, 'moved');
      }
    }
  }

  _continentProgressBonus(playerId, territoryName) {
    for (const continent of this.gameState.continents || []) {
      const lands = this._continentLands(continent);
      if (!lands.includes(territoryName) || lands.length < 2) continue;
      const owned = lands.filter((name) => this.gameState.getOwner(name) === playerId).length;
      if (owned > 0 && owned < lands.length) return true;
    }
    return false;
  }

  // One continent we already own except a single enemy territory we can
  // reach by land, and only when the force we have there beats our ratio.
  _finishableContinent(playerId, level) {
    const knobs = difficultyKnobs(level);
    let best = null;
    for (const continent of this.gameState.continents || []) {
      const lands = this._continentLands(continent);
      if (lands.length < 2) continue;
      const missing = lands.filter((name) => this.gameState.getOwner(name) !== playerId);
      if (missing.length !== 1) continue;
      const gap = missing[0];
      const owner = this.gameState.getOwner(gap);
      if (!owner || owner === playerId || this.gameState.areAllies?.(playerId, owner)) continue;
      const from = this._landNeighbors(gap).find((name) => this.gameState.getOwner(name) === playerId);
      if (!from) continue;
      let attack = 0;
      for (const name of lands) {
        if (this.gameState.getOwner(name) !== playerId) continue;
        const mine = (this.gameState.units[name] || []).filter((unit) => unit.owner === playerId);
        attack += this._calculatePower(mine, true);
      }
      const defense = this._calculatePower(this.gameState.units[gap] || [], false);
      if (attack / (defense || 0.5) < knobs.attackRatio) continue;
      const bonus = Number(continent.bonus) || 0;
      if (!best || bonus > best.bonus) best = { gap, from, bonus, lands };
    }
    return best;
  }

  // One step toward that gap. Not a search of every friendly territory.
  async _walkTowardContinent(playerId, level) {
    const finish = this._finishableContinent(playerId, level);
    if (!finish) return;
    const sources = this._landNeighbors(finish.from).filter((name) => (
      name !== finish.gap && this.gameState.getOwner(name) === playerId
    ));
    for (const source of sources) {
      const orders = [];
      for (const unit of this.gameState.units[source] || []) {
        if (unit.owner !== playerId || unit.moved) continue;
        const def = this.unitDefs?.[unit.type];
        if (!def || !(def.attack > 0) || !(unit.quantity > 1)) continue;
        const toMove = Math.floor(unit.quantity / 2);
        if (toMove > 0) orders.push({ type: unit.type, quantity: toMove });
      }
      if (orders.length === 0) continue;
      const stepped = this.gameState.moveUnits(source, finish.from, orders, this.unitDefs);
      if (stepped && stepped.success !== false) {
        const who = this.gameState.getPlayer?.(playerId) || this.gameState.players?.find((p) => p.id === playerId);
        if (who) this._logMove(who, 'ncm', source, finish.from, orders, 'moved');
      }
      return;
    }
  }

  // One weak territory that blocks someone else's continent bonus.
  _denialTarget(playerId) {
    let best = null;
    for (const continent of this.gameState.continents || []) {
      const lands = this._continentLands(continent);
      if (lands.length < 2) continue;
      const byOwner = new Map();
      for (const name of lands) {
        const owner = this.gameState.getOwner(name) || '';
        if (!byOwner.has(owner)) byOwner.set(owner, []);
        byOwner.get(owner).push(name);
      }
      for (const [owner, held] of byOwner) {
        if (!owner || owner === playerId) continue;
        if (this.gameState.areAllies?.(playerId, owner)) continue;
        const ownsAll = held.length === lands.length;
        const almost = held.length === lands.length - 1;
        if (!ownsAll && !almost) continue;
        const candidates = ownsAll
          ? lands.filter((name) => this.gameState.getOwner(name) === owner)
          : [lands.find((name) => this.gameState.getOwner(name) !== owner)].filter(Boolean);
        for (const gap of candidates) {
          const defense = this._calculatePower(
            (this.gameState.units[gap] || []).filter((unit) => unit.owner && unit.owner !== playerId),
            false,
          );
          if (!ownsAll && defense > 2) continue;
          const ownedByUs = this.gameState.getOwner(gap) === playerId;
          const adjacent = this._landNeighbors(gap).some((name) => this.gameState.getOwner(name) === playerId);
          if (!ownedByUs && !adjacent) continue;
          const bonus = Number(continent.bonus) || 0;
          const score = bonus + (ownsAll ? 5 : 0) - defense;
          if (!best || score > best.score) {
            best = { territory: gap, lands, ownedByUs, bonus, continent: continent.name, score };
          }
        }
      }
    }
    return best;
  }

  _isFrontline(territory, playerId) {
    const connections = this.gameState.getConnections(territory);
    return connections.some(c => {
      const owner = this.gameState.getOwner(c);
      const isWater = this.gameState.territories.find(t => t.name === c)?.isWater;
      return owner && owner !== playerId && !isWater;
    });
  }

  _aiProgressKey() {
    const gs = this.gameState;
    if (!gs) return '';
    return [
      gs.phase,
      gs.turnPhase,
      gs.currentPlayerIndex,
      gs.round,
      gs.unitsPlacedThisRound || 0,
      (gs.combatQueue || []).length,
      (gs.raidQueue || []).length,
      (gs.pendingPurchases || []).length,
    ].join('|');
  }

  _refundAllPending(playerId) {
    const rows = (this.gameState.pendingPurchases || []).filter((row) => row.owner === playerId);
    let back = 0;
    for (const row of rows) {
      const cost = Number(row.cost) || Number(this.unitDefs?.[row.type]?.cost) || 0;
      back += cost * (Number(row.quantity) || 0);
    }
    if (back > 0 && this.gameState.playerState?.[playerId]) {
      this.gameState.playerState[playerId].ipcs = (Number(this.gameState.playerState[playerId].ipcs) || 0) + back;
    }
    this.gameState.pendingPurchases = (this.gameState.pendingPurchases || [])
      .filter((row) => row.owner !== playerId);
  }

  // The phase handler returned the same seat. End the turn anyway.
  _forceAiHandoff(player) {
    const gs = this.gameState;
    if (!gs || !player || gs.currentPlayer?.id !== player.id || gs.gameOver) return;
    console.warn('[AI] Forcing a handoff from', gs.phase, gs.turnPhase, player.id);

    if (gs.phase === GAME_PHASES.PLAYING) {
      let guard = 0;
      while (gs.currentPlayer?.id === player.id && !gs.gameOver && guard++ < 8) {
        const phase = gs.turnPhase;
        const index = gs.currentPlayerIndex;
        gs.combatQueue = [];
        gs.raidQueue = [];
        if (phase === TURN_PHASES.PURCHASE || phase === TURN_PHASES.MOBILIZE) {
          this._refundAllPending(player.id);
        }
        gs.nextPhase();
        if (gs.currentPlayer?.id === player.id && gs.currentPlayerIndex === index && gs.turnPhase === phase) {
          gs.combatQueue = [];
          gs.raidQueue = [];
          this._refundAllPending(player.id);
          gs.nextTurn();
          break;
        }
      }
      return;
    }

    if (gs.phase === GAME_PHASES.UNIT_PLACEMENT) {
      const done = gs.finishPlacementRound(this.unitDefs, { allowNavalSkip: true });
      if (done?.ok === false && gs.currentPlayer?.id === player.id) {
        const pool = gs.getUnitsToPlace(player.id);
        for (const row of pool || []) row.quantity = 0;
        gs.finishPlacementRound(this.unitDefs, { allowNavalSkip: true });
      }
      return;
    }

    if (gs.phase === GAME_PHASES.TERRITORY_DRAFT && gs.draft) {
      gs.draft.pickIndex = (Number(gs.draft.pickIndex) || 0) + 1;
      if (gs.draft.pickIndex >= (gs.draft.order || []).length) gs._completeTerritoryDraft?.();
      else gs._syncDraftSeat?.();
      return;
    }

    if (gs.phase === GAME_PHASES.CAPITAL_PLACEMENT) {
      let capGuard = 0;
      do {
        gs.currentPlayerIndex++;
        if (gs.currentPlayerIndex >= gs.players.length) {
          gs.currentPlayerIndex = 0;
          gs.phase = GAME_PHASES.UNIT_PLACEMENT;
          gs.turnPhase = 'setup';
          gs.unitsPlacedThisRound = 0;
          break;
        }
        capGuard++;
      } while (gs.players[gs.currentPlayerIndex]?.surrendered && capGuard < gs.players.length);
    }
  }

  _setupSeaIsOpen(seaName, playerId) {
    const units = this.gameState.units?.[seaName] || [];
    return !units.some((unit) => (
      unit?.owner && unit.owner !== playerId && (Number(unit.quantity) || 0) > 0
    ));
  }

  _getAdjacentSeaZones(playerId) {
    const seaZones = new Set();
    const owned = this.gameState.territories
      .filter(t => !t.isWater && this.gameState.getOwner(t.name) === playerId);

    for (const territory of owned) {
      const t = this.gameState.territories.find(x => x.name === territory.name);
      if (!t?.connections) continue;

      for (const conn of t.connections) {
        const connT = this.gameState.territories.find(x => x.name === conn);
        if (connT?.isWater) {
          seaZones.add(conn);
        }
      }
    }
    return [...seaZones];
  }

  _notifyAction(action, data) {
    if (this.onAction) {
      this.onAction(action, data);
    }
  }

  _delay(ms) {
    // Hidden tab: skip cosmetic delays entirely. Nobody is watching, and
    // browsers throttle chained timers in hidden tabs so hard (≥1s each,
    // eventually 1/minute) that AI turns would stall for minutes — in
    // multiplayer this froze the game whenever the host alt-tabbed away.
    if (typeof document !== 'undefined' && document.hidden) {
      return Promise.resolve();
    }
    // In skip mode, use minimal delays
    const actualDelay = this.skipMode ? Math.min(ms, 50) : ms;
    return new Promise(resolve => setTimeout(resolve, actualDelay));
  }

  // Get appropriate delay based on skip mode
  _getActionDelay() {
    if (this.skipMode) return 100;
    return 800; // Default visible delay so players can see moves
  }
}

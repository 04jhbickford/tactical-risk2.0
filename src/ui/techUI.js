// Tech Research UI - popup for developing technologies during DEVELOP_TECH phase

import { TECHNOLOGIES, shouldShowTechResearch } from '../state/gameState.js';
import { promptCityState } from './cityStatePrompt.js';
import { battleSphereEnabled, battleSphereGroupRows, rollBankedLabel } from '../state/battleSphere.js';
import { BATTLE_SPHERE_GROUP_IDS, groupsWithCarriedTechTokens } from '../state/techDiceTokens.js';
import { researchableTechIds, resolveTechInfo } from '../state/radioDeception.js';
import { setShellFlag } from './mobileShell.js';
import { syncBottomSurfaces } from './bottomSurface.js';

export function escapeTechText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class TechUI {
  constructor() {
    this.gameState = null;
    this.onComplete = null;
    this.diceCount = 0;
    this.lastRolls = null;
    this.breakthrough = false;
    this.picksLeft = 0;
    this.isMinimized = false;
    this.techGroupId = null;

    this._create();
  }

  _create() {
    this.el = document.createElement('div');
    this.el.id = 'techPopup';
    this.el.className = 'tech-popup hidden';
    document.body.appendChild(this.el);
  }

  setGameState(gameState) {
    this.gameState = gameState;
  }

  setOnComplete(callback) {
    this.onComplete = callback;
  }

  show() {
    if (!shouldShowTechResearch(this.gameState?.phase, this.gameState?.turnPhase)) {
      return;
    }
    this.diceCount = 0;
    this.lastRolls = null;
    this.breakthrough = false;
    this.picksLeft = 0;
    this.techGroupId = null;
    this._render();
    this.el.classList.remove('hidden');
    this._syncSheetFlag();
  }

  hide() {
    this.el.classList.add('hidden');
    this._syncSheetFlag();
  }

  _syncSheetFlag() {
    const visible = !!this.el && !this.el.classList.contains('hidden');
    setShellFlag('tech-active', visible);
    syncBottomSurfaces();
  }

  _render() {
    if (!this.gameState) return;

    const player = this.gameState.currentPlayer;
    if (!player) return;

    const ipcs = this.gameState.getIPCs(player.id);
    const techState = this.gameState.playerTechs[player.id] || { techTokens: 0, unlockedTechs: [] };
    const maxDice = Math.floor(ipcs / 5);
    const availableTechs = this.gameState.getAvailableTechs(player.id);

    let html = `
      <div class="tech-content">
        <div class="tech-header">
          <div class="tech-title">Technology Research</div>
          <button class="left-modal-minimize-btn" data-action="toggle-minimize" title="${this.isMinimized ? 'Expand' : 'Minimize'}">${this.isMinimized ? '□' : '—'}</button>
        </div>

        <div class="tech-budget">
          <span class="tech-budget-label">Available IPCs:</span>
          <span class="tech-budget-value">${ipcs}</span>
          <span class="tech-cost-note">${this.gameState?.gameOptions?.techAcquisition === 'keep' ? '(5 IPCs per die, a miss keeps them)' : this.gameState?.gameOptions?.techAcquisition === 'buy' ? `(Buy for 20 IPCs during Purchase)` : '(5 IPCs per research die)'}</span>
        </div>
    `;

    // If we have a breakthrough, show tech selection
    if (this.breakthrough) {
      // Check if there are any available techs to unlock
      if (availableTechs.length === 0) {
        // All techs already unlocked - show message and continue button
        html += `
          <div class="tech-breakthrough">
            <div class="tech-breakthrough-title">Breakthrough!</div>
            <div class="tech-breakthrough-desc" style="color: #888;">
              You've already unlocked all technologies! Your research breakthrough has no effect.
            </div>
            <button class="tech-btn done" data-action="done" style="margin-top: 12px;">Continue</button>
          </div>
        `;
      } else {
        const picksLeft = this.picksLeft || 1;
        const pickLine = picksLeft > 1
          ? `Choose ${picksLeft} technologies (each 6 is one):`
          : 'Choose a technology to unlock:';
        html += `
          <div class="tech-breakthrough">
            <div class="tech-breakthrough-title">Breakthrough!</div>
            <div class="tech-breakthrough-desc">${pickLine}</div>
            <div class="tech-options">
              ${availableTechs.map(techId => {
                const tech = resolveTechInfo(techId, TECHNOLOGIES, this.gameState?.gameOptions);
                return `
                  <button class="tech-option" data-tech="${techId}">
                    <span class="tech-option-name">${tech.name}</span>
                    <span class="tech-option-desc">${tech.description}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }
    } else if (this.lastRolls) {
      // Show roll results - horizontal row like combat
      html += `
        <div class="tech-results">
          <div class="tech-results-title">Research Results</div>
          <div class="dice-display tech-dice-row">
            ${this.lastRolls.map(roll => `
              <div class="die ${roll === 6 ? 'hit' : 'miss'}">${roll}</div>
            `).join('')}
          </div>
          <div class="tech-results-msg ${this.lastRolls.some(r => r === 6) ? 'success' : 'fail'}">
            ${this._breakthroughMessage(this.lastRolls)}
          </div>
        </div>
      `;
    } else if (this.gameState?.gameOptions?.techAcquisition === 'buy') {
      html += `
        <div class="tech-dice-select">
          <div class="tech-dice-label">Buy a technology for 20 IPCs during Purchase. No research dice.</div>
        </div>
      `;
    } else {
      if (battleSphereEnabled(this.gameState?.gameOptions)) {
        if (!this.techGroupId) {
          const held = groupsWithCarriedTechTokens(this.gameState.playerTechs?.[player.id]);
          if (held.length === 1) this.techGroupId = held[0];
        }
        const rows = battleSphereGroupRows(this.gameState.getAvailableTechs?.(player.id, null) || []);
        html += `<div class="pp-tech-groups" role="group" aria-label="Technology group">${rows.map((group) => {
          const count = this.gameState.techDiceForRoll?.(player.id, group.id)
            ?? (this.gameState.techTokensFor?.(player.id, group.id) || 0);
          const rolled = !!this.gameState.hasRolledTechGroupThisTurn?.(player.id, group.id);
          const canRoll = count > 0 && !rolled;
          const carriedClass = canRoll ? ' has-carried' : '';
          return `<button type="button" class="pp-action-btn ${canRoll ? 'primary' : 'secondary'}${carriedClass}" data-action="tech-group" data-group="${escapeTechText(group.id)}" data-carried="${count}" ${canRoll || group.selectable ? '' : 'disabled'}>${escapeTechText(rollBankedLabel(group.label, count))}</button>`;
        }).join('')}</div>`;
        html += `<div class="tech-dice-label">Purchase Additional Dice</div>`;
      }
      html += `
        <div class="tech-dice-select">
          <div class="tech-dice-label">Research Dice: <span class="tech-dice-count">${this.diceCount}</span></div>
          <div class="tech-dice-controls">
            <button class="tech-dice-btn minus" ${this.diceCount <= 0 ? 'disabled' : ''}>−</button>
            <input type="range" class="tech-dice-slider" min="0" max="${maxDice}" value="${this.diceCount}">
            <button class="tech-dice-btn plus" ${this.diceCount >= maxDice ? 'disabled' : ''}>+</button>
          </div>
          <div class="tech-dice-cost">Cost: ${this.diceCount * 5} IPCs</div>
        </div>
      `;
    }

    // Unlocked techs
    if (techState.unlockedTechs.length > 0) {
      html += `
        <div class="tech-unlocked">
          <div class="tech-unlocked-label">Unlocked Technologies:</div>
          <div class="tech-unlocked-list">
            ${techState.unlockedTechs.map(techId => {
              const tech = resolveTechInfo(techId, TECHNOLOGIES, this.gameState?.gameOptions);
              if (!tech) return '';
              return `<span class="tech-badge">${tech.name}</span>`;
            }).join('')}
          </div>
        </div>
      `;
    }

    // Actions
    html += `<div class="tech-actions">`;

    const groupBlocked = battleSphereEnabled(this.gameState?.gameOptions) && !this.techGroupId;
    if (this.breakthrough) {
      // No skip button during breakthrough - must choose
    } else if (this.lastRolls) {
      html += `
        <button class="tech-btn done" data-action="done">Continue</button>
      `;
    } else {
      const sphere = battleSphereEnabled(this.gameState?.gameOptions);
      const carried = battleSphereEnabled(this.gameState?.gameOptions)
        ? (this.gameState.techDiceForRoll?.(player.id, this.techGroupId)
          ?? this.gameState.techTokensFor?.(player.id, this.techGroupId)
          ?? 0)
        : (this.gameState.techTokensFor?.(player.id, this.techGroupId || null) || 0);
      const rolled = sphere
        ? !!this.gameState?.hasRolledTechGroupThisTurn?.(player.id, this.techGroupId)
        : !!this.gameState?.hasRolledTechThisTurn?.(player.id);
      if (!rolled && (this.diceCount > 0 || carried > 0)) {
        html += `
          <button class="tech-btn roll" data-action="roll" ${groupBlocked ? 'disabled' : ''}>Roll Research Dice</button>
        `;
      }
      if (sphere && this.gameState.mustRollTechDice?.(player.id)) {
        html += `<button class="tech-btn roll" data-action="roll-all">Roll All Dice</button>`;
      }
      const skipBlocked = !!this.gameState.mustRollTechDice?.(player.id);
      html += `
        <button class="tech-btn skip" data-action="skip" ${skipBlocked ? 'disabled' : ''}>Skip Research</button>
      `;
    }

    html += `</div></div>`;

    this.el.innerHTML = html;
    this._bindEvents();
  }

  _bindEvents() {
    // Minimize toggle
    this.el.querySelector('[data-action="toggle-minimize"]')?.addEventListener('click', () => {
      this.isMinimized = !this.isMinimized;
      this.el.classList.toggle('minimized', this.isMinimized);
      this._render();
    });

    this.el.querySelectorAll('[data-action="tech-group"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        this.techGroupId = btn.dataset.group || null;
        const count = Number(btn.dataset.carried) || 0;
        if (count > 0) this._rollDice();
        else this._render();
      });
    });

    // Dice controls
    this.el.querySelector('.tech-dice-btn.minus')?.addEventListener('click', () => {
      if (this.diceCount > 0) {
        this.diceCount--;
        this._render();
      }
    });

    this.el.querySelector('.tech-dice-btn.plus')?.addEventListener('click', () => {
      const ipcs = this.gameState.getIPCs(this.gameState.currentPlayer.id);
      const maxDice = Math.floor(ipcs / 5);
      if (this.diceCount < maxDice) {
        this.diceCount++;
        this._render();
      }
    });

    this.el.querySelector('.tech-dice-slider')?.addEventListener('input', (e) => {
      this.diceCount = parseInt(e.target.value);
      this._render();
    });

    // Tech selection (after breakthrough)
    this.el.querySelectorAll('.tech-option').forEach(btn => {
      btn.addEventListener('click', async () => {
        const techId = btn.dataset.tech;
        const territory = await this._cityStateTerritory(techId);
        if (techId === 'cityState' && territory === null && (this.gameState.cityStateTargetRows?.() || []).length) return;
        this.gameState.unlockTech(this.gameState.currentPlayer.id, techId, { territory });
        this._logCityStateLine();
        if (this._consumeTechPick()) return;
      });
    });

    // Action buttons
    this.el.querySelectorAll('.tech-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;

        switch (action) {
          case 'roll':
            this._rollDice();
            break;
          case 'roll-all':
            this.performInlineRollAll().then(() => this._render());
            break;
          case 'skip':
          case 'done':
            if (action === 'skip' && this.gameState?.mustRollTechDice?.()) return;
            this._complete();
            break;
        }
      });
    });
  }

  async _rollDice() {
    const groupId = this.techGroupId || null;
    const carried = battleSphereEnabled(this.gameState?.gameOptions)
      ? (this.gameState.techDiceForRoll?.(this.gameState.currentPlayer?.id, groupId)
        ?? this.gameState.techTokensFor?.(this.gameState.currentPlayer?.id, groupId)
        ?? 0)
      : (this.gameState.techTokensFor?.(this.gameState.currentPlayer?.id, groupId) || 0);
    if (this.diceCount <= 0 && carried <= 0) return;
    if (battleSphereEnabled(this.gameState?.gameOptions) && !this.techGroupId) return;
    if (battleSphereEnabled(this.gameState?.gameOptions)) {
      if (this.gameState.hasRolledTechGroupThisTurn?.(this.gameState.currentPlayer?.id, this.techGroupId)) return;
    } else if (this.gameState.hasRolledTechThisTurn?.(this.gameState.currentPlayer?.id)) {
      return;
    }

    const player = this.gameState.currentPlayer;

    // Purchase the dice first
    if (this.diceCount > 0) {
      this.gameState.purchaseTechDice(player.id, this.diceCount, { groupId: this.techGroupId || null });
    }

    // Show rolling animation for 1 second. Count only this category.
    this._showRollingAnimation(carried + this.diceCount);

    await new Promise(resolve => setTimeout(resolve, 1000));

    // Roll
    const result = this.gameState.rollTechDice(player.id, { groupId: this.techGroupId || null });
    this._logAssigned(player, result);
    await this._offerCityState();
    this.lastRolls = result.rolls;
    this.picksLeft = Array.isArray(result.assigned) ? 0 : (result.picks ?? (result.success ? 1 : 0));
    this.breakthrough = this.picksLeft > 0;
    this.diceCount = 0;

    this._render();
  }

  _showRollingAnimation(diceCount = this.diceCount) {
    const diceArea = this.el.querySelector('.tech-dice-select');
    if (!diceArea) return;
    const n = Math.max(0, Math.floor(Number(diceCount) || 0));

    let html = `
      <div class="tech-rolling">
        <div class="tech-rolling-title">Rolling ${n} dice...</div>
        <div class="dice-display tech-dice-row">
    `;

    for (let i = 0; i < n; i++) {
      const delay = i * 30;
      html += `<div class="die die-3d rolling" style="animation-delay: ${delay}ms">${Math.floor(Math.random() * 6) + 1}</div>`;
    }

    html += `</div></div>`;
    diceArea.innerHTML = html;

    // Animate values
    const animateInterval = setInterval(() => {
      const dice = diceArea.querySelectorAll('.die');
      dice.forEach(die => {
        die.textContent = Math.floor(Math.random() * 6) + 1;
      });
    }, 100);

    setTimeout(() => clearInterval(animateInterval), 1000);
  }

  async _cityStateTerritory(techId) {
    if (techId !== 'cityState') return null;
    const rows = this.gameState?.cityStateTargetRows?.() || [];
    if (!rows.length || this.gameState.currentPlayer?.isAI) return null;
    return promptCityState(this.gameState);
  }

  _logCityStateLine() {
    const line = this.gameState?.lastTechNotice?.[0];
    if (!line || !String(line).startsWith('City State:')) return;
    const player = this.gameState.currentPlayer;
    if (this.actionLog?.log) {
      this.actionLog.log('tech', { message: line, tech: line, color: player?.color });
    }
  }

  async _offerCityState() {
    if (!this.gameState?.needsCityStateChoice?.()) return;
    const territory = await promptCityState(this.gameState);
    if (!territory) return;
    this.gameState.confirmCityState(this.gameState.currentPlayer?.id, territory);
    this._logCityStateLine();
  }

  _logAssigned(player, result) {
    const lines = Array.isArray(result?.lines) ? result.lines : [];
    if (!lines.length || !this.actionLog?.log) return;
    for (const message of lines) {
      this.actionLog.log('tech', { message, tech: message, color: player?.color });
    }
  }

  _breakthroughMessage(rolls) {
    const sixes = (rolls || []).filter((face) => face === 6).length;
    if (sixes <= 0) return 'No breakthrough this time.';
    const picks = this.picksLeft || (sixes > 0 ? 1 : 0);
    if (picks > 1) return `${picks} breakthroughs. Pick ${picks} technologies.`;
    return 'Breakthrough! Rolled a 6!';
  }

  // One distinct tech per breakthrough. Off is a single pick (today).
  _consumeTechPick({ centered = false, playerId = null } = {}) {
    this.picksLeft = Math.max(0, (this.picksLeft || 1) - 1);
    const id = playerId || this.gameState?.currentPlayer?.id;
    const more = id ? (this.gameState.getAvailableTechs(id) || []) : [];
    if (this.picksLeft > 0 && more.length > 0) {
      this.breakthrough = true;
      if (centered) this._showCenteredTechSelection(this.lastRolls || [], id);
      else this._render();
      return true;
    }
    this.breakthrough = false;
    this.picksLeft = 0;
    this.lastRolls = null;
    if (centered) {
      this._hideCenteredDiceResult();
      if (this.onComplete) this.onComplete();
    } else {
      this._complete();
    }
    return true;
  }

  _complete() {
    this.hide();
    if (this.onComplete) {
      this.onComplete();
    }
  }

  // End Phase already rolled carried keep-tokens. Show that result.
  // Do not roll again and do not stack a second toast on the phase tip.
  revealCompletedRoll(result) {
    if (!result?.rolls?.length || !this.gameState) return;
    this.lastRolls = result.rolls;
    this.picksLeft = result.picks ?? (result.success ? 1 : 0);
    this.breakthrough = this.picksLeft > 0;
    this._showCenteredDiceResult(result.rolls.length, result, false);
    // The side pane owns the technology choice so End Phase stays visible.
    const hold = this.picksLeft > 0 ? 900 : 2000;
    setTimeout(() => this._hideCenteredDiceResult(), hold);
  }

  // Inline roll - shows centered dice result instead of full modal
  async performInlineRoll(diceCount, options = {}) {
    if (!shouldShowTechResearch(this.gameState?.phase, this.gameState?.turnPhase)) {
      return;
    }
    if (this.gameState?.gameOptions?.techAcquisition === 'buy'
      || this.gameState?.gameOptions?.techAcquisition === 'none') return;

    const player = this.gameState.currentPlayer;
    if (!player) return;

    const buying = Math.max(0, Number(diceCount) || 0);
    const groupId = options.groupId || null;
    const sphere = battleSphereEnabled(this.gameState?.gameOptions);
    if (sphere) {
      if (!groupId) return;
      if (this.gameState.hasRolledTechGroupThisTurn?.(player.id, groupId)) return;
    } else if (this.gameState.hasRolledTechThisTurn?.(player.id)) {
      return;
    }
    const carried = sphere
      ? (this.gameState.techDiceForRoll?.(player.id, groupId)
        ?? this.gameState.techTokensFor?.(player.id, groupId)
        ?? 0)
      : (this.gameState.techTokensFor?.(player.id, groupId)
        ?? (Number(this.gameState.playerTechs?.[player.id]?.techTokens) || 0));
    if (buying <= 0 && carried <= 0) return;

    // Purchase the new dice first. Carried tokens (keep-until-success) roll with them.
    if (buying > 0) this.gameState.purchaseTechDice(player.id, buying, { groupId });
    const total = sphere
      ? (this.gameState.techDiceForRoll?.(player.id, groupId)
        ?? this.gameState.techTokensFor?.(player.id, groupId)
        ?? buying)
      : (this.gameState.techTokensFor?.(player.id, groupId) || buying);

    // Create centered dice result overlay
    this._showCenteredDiceResult(total, null, true); // Show rolling state

    // Wait for rolling animation
    await new Promise(resolve => setTimeout(resolve, 1200));

    // Perform the actual roll
    const result = this.gameState.rollTechDice(player.id, { groupId: options.groupId || null });
    this._logAssigned(player, result);
    await this._offerCityState();
    this.picksLeft = Array.isArray(result.assigned) ? 0 : (result.picks ?? (result.success ? 1 : 0));
    this.breakthrough = this.picksLeft > 0;

    // Show final result. A breakthrough is chosen in the side pane.
    this._showCenteredDiceResult(total, result, false);
    const hold = this.picksLeft > 0 ? 900 : 2000;
    await new Promise(resolve => setTimeout(resolve, hold));
    this._hideCenteredDiceResult();
    if (this.picksLeft <= 0 && this.onComplete) this.onComplete();
  }

  _unrolledTechDiceCount(player) {
    if (!player) return 0;
    if (!battleSphereEnabled(this.gameState?.gameOptions)) {
      return this.gameState.techTokensFor?.(player.id) || 0;
    }
    const legacy = this.gameState._legacyTechTokens?.(player.id) || 0;
    if (legacy > 0) return legacy;
    return BATTLE_SPHERE_GROUP_IDS.reduce((sum, groupId) => {
      if (this.gameState.hasRolledTechGroupThisTurn?.(player.id, groupId)) return sum;
      return sum + (this.gameState.techTokensFor?.(player.id, groupId) || 0);
    }, 0);
  }

  async performInlineRollAll() {
    if (!shouldShowTechResearch(this.gameState?.phase, this.gameState?.turnPhase)) return;
    if (this.gameState?.gameOptions?.techAcquisition === 'buy'
      || this.gameState?.gameOptions?.techAcquisition === 'none') return;
    const player = this.gameState.currentPlayer;
    if (!player || !this.gameState.mustRollTechDice?.(player.id)) return;
    const total = this._unrolledTechDiceCount(player);
    this._showCenteredDiceResult(total, null, true);
    await new Promise(resolve => setTimeout(resolve, 1200));
    const result = this.gameState.rollAllTechDice
      ? this.gameState.rollAllTechDice(player.id)
      : this.gameState.rollTechDice(player.id);
    this._logAssigned(player, result);
    await this._offerCityState();
    this.picksLeft = Array.isArray(result.assigned) ? 0 : (result.picks ?? (result.success ? 1 : 0));
    this.breakthrough = this.picksLeft > 0;
    this._showCenteredDiceResult(total, result, false);
    const hold = this.picksLeft > 0 ? 900 : 2000;
    await new Promise(resolve => setTimeout(resolve, hold));
    this._hideCenteredDiceResult();
    if (this.picksLeft <= 0 && this.onComplete) this.onComplete();
  }

  _showCenteredDiceResult(diceCount, result, isRolling) {
    // Create or reuse overlay element
    let overlay = document.getElementById('techDiceOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'techDiceOverlay';
      overlay.className = 'tech-dice-overlay';
      document.body.appendChild(overlay);
    }

    let html = `<div class="tech-dice-result-box">`;

    if (isRolling) {
      html += `
        <div class="tech-dice-result-title">Rolling Research Dice...</div>
        <div class="dice-display tech-dice-centered">`;
      for (let i = 0; i < diceCount; i++) {
        const delay = i * 50;
        html += `<div class="die die-3d rolling" style="animation-delay: ${delay}ms">${Math.floor(Math.random() * 6) + 1}</div>`;
      }
      html += `</div></div>`;

      // Start rolling animation
      overlay.innerHTML = html;
      overlay.classList.remove('hidden');

      // Animate dice values
      const animateInterval = setInterval(() => {
        const dice = overlay.querySelectorAll('.die');
        dice.forEach(die => {
          die.textContent = Math.floor(Math.random() * 6) + 1;
        });
      }, 80);

      // Store interval for cleanup
      overlay.dataset.animateInterval = animateInterval;
    } else {
      // Clear any animation interval
      if (overlay.dataset.animateInterval) {
        clearInterval(parseInt(overlay.dataset.animateInterval));
      }

      const lines = Array.isArray(result?.lines) ? result.lines : [];
      const hasBreakthrough = result?.success && !lines.length;
      const resultMsg = lines.length
        ? lines.map((line) => escapeTechText(line)).join('<br>')
        : (hasBreakthrough
          ? 'Rolled a 6! Choose your technology...'
          : (this.gameState?.gameOptions?.techAcquisition === 'keep' ? 'No breakthrough. Dice kept for the next turn.' : 'No breakthrough this time'));
      html += `
        <div class="tech-dice-result-title">${lines.length ? 'Research Results' : (hasBreakthrough ? 'Breakthrough' : 'Research Results')}</div>
        <div class="dice-display tech-dice-centered">
          ${result.rolls.map(roll => `
            <div class="die ${roll === 6 ? 'hit' : 'miss'}">${roll}</div>
          `).join('')}
        </div>
        <div class="tech-dice-result-msg ${result?.success ? 'success' : 'fail'}">
          ${resultMsg}
        </div>
        ${!hasBreakthrough ? `<button class="tech-dice-close-btn">Continue</button>` : ''}
      </div>`;

      overlay.innerHTML = html;
      overlay.classList.remove('hidden');
      overlay.classList.toggle('breakthrough', hasBreakthrough);

      // Add click handler for close button
      if (!hasBreakthrough) {
        overlay.querySelector('.tech-dice-close-btn')?.addEventListener('click', () => {
          this._hideCenteredDiceResult();
          if (this.onComplete) {
            this.onComplete();
          }
        });
      }
    }
  }

  _hideCenteredDiceResult() {
    const overlay = document.getElementById('techDiceOverlay');
    if (overlay) {
      if (overlay.dataset.animateInterval) {
        clearInterval(parseInt(overlay.dataset.animateInterval));
      }
      overlay.classList.add('hidden');
    }
    try { this.onRevealHidden?.(); } catch { /* guide sync is optional */ }
  }

  _showCenteredTechSelection(rolls, playerId) {
    const overlay = document.getElementById('techDiceOverlay');
    if (!overlay) return;

    // Get available techs
    const techState = this.gameState.playerTechs?.[playerId] || { unlockedTechs: [] };
    const unlockedTechs = techState.unlockedTechs || [];
    const availableTechs = researchableTechIds(Object.keys(TECHNOLOGIES), this.gameState?.gameOptions)
      .filter((id) => !unlockedTechs.includes(id))
      .map((id) => [id, resolveTechInfo(id, TECHNOLOGIES, this.gameState?.gameOptions)])
      .filter(([, tech]) => tech);

    let html = `<div class="tech-dice-result-box breakthrough">
      <div class="tech-dice-result-title">🔬 BREAKTHROUGH!</div>
      <div class="dice-display tech-dice-centered">
        ${rolls.map(roll => `
          <div class="die ${roll === 6 ? 'hit' : 'miss'}">${roll}</div>
        `).join('')}
      </div>
      <div class="tech-select-header">${(this.picksLeft || 1) > 1 ? `Choose ${this.picksLeft} technologies:` : 'Choose a Technology to Unlock:'}</div>
      <div class="tech-select-options">`;

    for (const [id, tech] of availableTechs) {
      html += `
        <button class="tech-select-btn" data-tech="${id}">
          <span class="tech-select-name">${tech.name}</span>
          <span class="tech-select-desc">${tech.description}</span>
        </button>`;
    }

    html += `</div></div>`;

    overlay.innerHTML = html;
    overlay.classList.add('breakthrough');

    // Bind click events for tech selection
    overlay.querySelectorAll('.tech-select-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const techId = btn.dataset.tech;
        const territory = await this._cityStateTerritory(techId);
        if (techId === 'cityState' && territory === null && (this.gameState.cityStateTargetRows?.() || []).length) return;
        this.gameState.unlockTech(playerId, techId, { territory });
        this._logCityStateLine();
        if (this._consumeTechPick({ centered: true, playerId })) return;
      });
    });
  }
}

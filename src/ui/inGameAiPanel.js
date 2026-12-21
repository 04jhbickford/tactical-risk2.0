// Main Menu In-Game AI rules. Data lives in src/ai/inGameAiRules.js.

import { inGameAiRulesModel } from '../ai/inGameAiRules.js';

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function inGameAiPanelHtml(model = inGameAiRulesModel()) {
  const core = model.core.map((line, index) => (
    `<li>${escapeText(line)}</li>`
  )).join('');
  const difficulties = model.difficulties.map((row) => `
    <div class="in-game-ai-block" data-ai-difficulty="${escapeText(row.id)}">
      <h4>${escapeText(row.name)}</h4>
      <p>${escapeText(row.rules)}</p>
    </div>
  `).join('');
  const specializations = model.specializations.map((row) => `
    <div class="in-game-ai-block" data-ai-specialization="${escapeText(row.id)}">
      <h4>${escapeText(row.name)}</h4>
      <p>${escapeText(row.rules)}</p>
    </div>
  `).join('');
  return `
    <div class="rules-content in-game-ai-content">
      <div class="rules-header">
        <div class="rules-header-copy">
          <h2>${escapeText(model.title)}</h2>
        </div>
        <button type="button" class="rules-close" aria-label="Close">✕</button>
      </div>
      <div class="rules-sections">
        <section class="rules-section" data-in-game-ai="core">
          <h3>${escapeText(model.coreTitle)}</h3>
          <ol>${core}</ol>
        </section>
        <section class="rules-section" data-in-game-ai="difficulties">
          <h3>Difficulties</h3>
          ${difficulties}
        </section>
        <section class="rules-section" data-in-game-ai="specializations">
          <h3>Specializations</h3>
          ${specializations}
        </section>
      </div>
    </div>
  `;
}

export class InGameAiPanel {
  constructor() {
    this.isVisible = false;
    this._create();
  }

  _create() {
    this.el = document.createElement('div');
    this.el.id = 'inGameAiPanel';
    this.el.className = 'rules-panel in-game-ai-panel hidden';
    this.el.innerHTML = inGameAiPanelHtml();
    document.body.appendChild(this.el);
    this.el.querySelector('.rules-close')?.addEventListener('click', () => this.hide());
    this.el.addEventListener('click', (event) => {
      if (event.target === this.el) this.hide();
    });
  }

  show() {
    this.el.classList.remove('hidden');
    this.isVisible = true;
  }

  hide() {
    this.el.classList.add('hidden');
    this.isVisible = false;
  }
}

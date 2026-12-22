// Main Menu In-Game AI rules. Data lives in src/ai/inGameAiRules.js.

import { inGameAiRulesModel } from '../ai/inGameAiRules.js';

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function rulesBodyHtml(text) {
  const raw = String(text || '').trim();
  if (!raw || raw === 'Rules not written') return `<p>${escapeText(raw || 'Rules not written')}</p>`;
  const blocks = raw.split(/\n{2,}/);
  return `<div class="in-game-ai-rules">${blocks.map((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return '';
    const heading = /^(Primary Priorities|Secondary Priorities:?|Technology [Pp]riorities:?)/.test(lines[0]);
    const items = [];
    const dashes = [];
    const paras = [];
    let title = '';
    for (const line of lines) {
      if (!title && heading && line === lines[0] && !/^\d+\./.test(line) && !/^Technology /i.test(line)) {
        title = line.replace(/:$/, '');
        continue;
      }
      if (!title && heading && line === lines[0] && /^Technology [Pp]riorities:?$/.test(line)) {
        title = line.replace(/:$/, '');
        continue;
      }
      const numbered = line.match(/^\d+\.\s+(.*)$/);
      if (numbered) {
        items.push(numbered[1]);
        continue;
      }
      const dashed = line.match(/^[-–]\s*(.*)$/);
      if (dashed) {
        dashes.push(dashed[1]);
        continue;
      }
      paras.push(line);
    }
    const head = title ? `<h5>${escapeText(title)}</h5>` : '';
    const list = items.length ? `<ol>${items.map((item) => `<li>${escapeText(item)}</li>`).join('')}</ol>` : '';
    const bullets = dashes.length ? `<ul>${dashes.map((item) => `<li>${escapeText(item)}</li>`).join('')}</ul>` : '';
    const copy = paras.map((line) => `<p>${escapeText(line)}</p>`).join('');
    return `${head}${list}${bullets}${copy}`;
  }).join('')}</div>`;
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
      ${rulesBodyHtml(row.rules)}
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

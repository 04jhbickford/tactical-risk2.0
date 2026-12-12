// Desktop match log. One collapsible section per player turn, in the same
// line shape as the Discord turn ping. The rows live on game state.

export class MatchLogPanel {
  constructor() {
    this.gameState = null;
    this._unsubscribe = null;
    this._open = new Set();
    this._create();
  }

  _create() {
    this.el = document.createElement('aside');
    this.el.id = 'matchLogPanel';
    this.el.className = 'match-log-panel hidden';
    this.el.innerHTML = `
      <button type="button" class="match-log-header" aria-expanded="false">
        <span class="match-log-title">Match</span>
        <span class="match-log-toggle" aria-hidden="true">▸</span>
      </button>
      <div class="match-log-body" hidden></div>
    `;
    document.body.appendChild(this.el);
    this.el.querySelector('.match-log-header').addEventListener('click', () => {
      const open = this.el.classList.toggle('open');
      this.el.querySelector('.match-log-header').setAttribute('aria-expanded', open ? 'true' : 'false');
      this.el.querySelector('.match-log-toggle').textContent = open ? '▾' : '▸';
      this.el.querySelector('.match-log-body').hidden = !open;
    });
  }

  setGameState(gameState) {
    if (this._unsubscribe) this._unsubscribe();
    this.gameState = gameState;
    this._unsubscribe = gameState?.subscribe?.(() => this._render()) || null;
    this._render();
  }

  show() {
    // Retired map overlay. The Log tab is the turn history. Calling show
    // must not put the black Match bar back over the map.
    this.el.classList.add('hidden');
  }

  hide() {
    this.el.classList.add('hidden');
  }

  _render() {
    const body = this.el.querySelector('.match-log-body');
    const sections = Array.isArray(this.gameState?.matchLog) ? this.gameState.matchLog : [];
    this.el.querySelector('.match-log-title').textContent = sections.length
      ? `Match ${sections.length}`
      : 'Match';
    if (!sections.length) {
      body.innerHTML = '<p class="match-log-empty">No losses yet</p>';
      return;
    }
    body.innerHTML = sections.map((section, index) => {
      const title = `R${section.round || 1} ${section.playerName || section.playerId || 'Seat'}`;
      const lines = (section.lines || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('');
      const key = section.key || String(index);
      const open = this._open.has(key) ? ' open' : '';
      return `
        <details class="match-log-turn"${open} data-key="${escapeHtml(key)}">
          <summary>${escapeHtml(title)}</summary>
          <ul>${lines}</ul>
        </details>
      `;
    }).join('');
    body.querySelectorAll('.match-log-turn').forEach((el) => {
      el.addEventListener('toggle', () => {
        const key = el.getAttribute('data-key');
        if (!key) return;
        if (el.open) this._open.add(key);
        else this._open.delete(key);
      });
    });
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Industrial Espionage. One opponent, one press.
// Phone: bottom sheet. Desktop and tablet: compact dialog.
// Closing it does not choose. The turn stays where it is.
// Names are text. A player name is never written as HTML.

import { isMobileShell } from './mobileShell.js';

export function promptEspionage(gameState) {
  const rows = gameState?.espionageTargetRows?.() || [];
  const doc = typeof document !== 'undefined' ? document : null;
  if (!rows.length || !doc?.body || typeof doc.createElement !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const phone = isMobileShell();
    const root = doc.createElement('div');
    root.className = `tr-confirm tr-espionage ${phone ? 'tr-confirm--sheet' : 'tr-confirm--dialog'}`;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Industrial Espionage');

    const backdrop = doc.createElement('div');
    backdrop.className = 'tr-confirm-backdrop';

    const panel = doc.createElement('div');
    panel.className = 'tr-confirm-panel';

    const title = doc.createElement('p');
    title.className = 'tr-confirm-message';
    title.textContent = 'Choose an opponent for Industrial Espionage';

    const list = doc.createElement('div');
    list.className = 'tr-espionage-targets';

    const buttons = rows.map((row) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'tr-confirm-btn tr-espionage-target';
      button.setAttribute('data-espionage-target', row.id);
      const ipc = Math.max(0, Math.floor(Number(row.ipcs) || 0));
      if (row.takenTurn) {
        const anticipated = Math.max(0, Math.floor(Number(row.anticipatedIpcs) || 0));
        button.textContent = `${row.name} · ${ipc} IPCs · Anticipated IPCs ${anticipated}`;
      } else {
        button.textContent = `${row.name} · ${ipc} IPCs`;
      }
      list.appendChild(button);
      return button;
    });

    const note = doc.createElement('p');
    note.className = 'tr-confirm-message tr-espionage-note';
    note.textContent = "Industrial Espionage will take place at the beginning of this opponent's next turn.";

    panel.appendChild(title);
    panel.appendChild(list);
    panel.appendChild(note);
    root.appendChild(backdrop);
    root.appendChild(panel);
    doc.body.appendChild(root);

    const previouslyFocused = doc.activeElement;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      for (const button of buttons) button.disabled = true;
      doc.removeEventListener('keydown', onKey);
      root.remove();
      if (previouslyFocused && previouslyFocused.focus) {
        try { previouslyFocused.focus(); } catch { /* node is gone */ }
      }
      resolve(value || null);
    };
    const onKey = (event) => {
      const key = event?.key;
      if (key === 'Escape') {
        event.preventDefault?.();
        finish(null);
        return;
      }
      if (key !== 'Tab' || !buttons.length) return;
      const current = buttons.indexOf(doc.activeElement);
      event.preventDefault?.();
      const next = event.shiftKey
        ? buttons[(current - 1 + buttons.length) % buttons.length]
        : buttons[(current + 1) % buttons.length];
      next?.focus();
    };
    doc.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', () => finish(null));
    buttons.forEach((button, index) => {
      button.addEventListener('click', () => {
        if (done) return;
        finish(rows[index].id);
      });
    });
    buttons[0]?.focus();
  });
}

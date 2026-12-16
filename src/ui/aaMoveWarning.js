// Yes/No before an air move that will draw AA, then the end-of-phase
// casualty choice and the losses notice. Phone uses the bottom sheet.
// Same confirm chrome as the landing warning. No new colours.

import { isMobileShell } from './mobileShell.js';
import { formatUnitName } from '../utils/unitNames.js';
import { formatAaKilledLine } from '../state/ownerLosses.js';

const WARNING = 'Such movement will incur enemy AA fire -- do you wish to continue?';

function docOf() {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc?.body || typeof doc.createElement !== 'function') return null;
  return doc;
}

function shell(doc, label, dataset) {
  const phone = isMobileShell();
  const root = doc.createElement('div');
  root.className = `tr-confirm ${phone ? 'tr-confirm--sheet' : 'tr-confirm--dialog'}`;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', label);
  Object.assign(root.dataset, dataset);
  const backdrop = doc.createElement('div');
  backdrop.className = 'tr-confirm-backdrop';
  const panel = doc.createElement('div');
  panel.className = 'tr-confirm-panel';
  root.appendChild(backdrop);
  root.appendChild(panel);
  return { root, panel };
}

function button(doc, label, kind, extra) {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = `tr-confirm-btn ${kind === 'ok' ? 'tr-confirm-ok' : 'tr-confirm-cancel'}`;
  btn.textContent = label;
  if (extra) Object.assign(btn.dataset, extra);
  return btn;
}

export function confirmAaMoveWarning() {
  const doc = docOf();
  if (!doc) return Promise.resolve(false);
  return new Promise((resolve) => {
    const { root, panel } = shell(doc, 'Enemy AA fire', { aaWarning: '1' });
    const msg = doc.createElement('p');
    msg.className = 'tr-confirm-message';
    msg.textContent = WARNING;
    const actions = doc.createElement('div');
    actions.className = 'tr-confirm-actions';
    const noBtn = button(doc, 'No', 'cancel', { aaChoice: 'no' });
    const yesBtn = button(doc, 'Yes', 'ok', { aaChoice: 'yes' });
    actions.appendChild(noBtn);
    actions.appendChild(yesBtn);
    panel.appendChild(msg);
    panel.appendChild(actions);
    doc.body.appendChild(root);
    const previouslyFocused = doc.activeElement;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      doc.removeEventListener('keydown', onKey);
      root.remove();
      if (previouslyFocused && previouslyFocused.focus) {
        try { previouslyFocused.focus(); } catch { /* node is gone */ }
      }
      resolve(!!value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') finish(false);
    };
    noBtn.addEventListener('click', () => finish(false));
    yesBtn.addEventListener('click', () => finish(true));
    backdropClose(root, () => finish(false));
    doc.addEventListener('keydown', onKey);
    yesBtn.focus();
  });
}

function backdropClose(root, onClose) {
  const backdrop = root.querySelector('.tr-confirm-backdrop');
  if (backdrop) backdrop.addEventListener('click', onClose);
}

function unitWord(type, n) {
  const name = formatUnitName(type);
  if (n === 1) return name;
  if (name === 'Infantry' || name === 'Artillery' || /s$/i.test(name)) return name;
  return `${name}s`;
}

export function confirmFlyoverCasualties(groups, unitDefs) {
  const doc = docOf();
  const preselect = {};
  for (const group of groups || []) {
    if ((group?.hits || 0) <= 0) continue;
    preselect[group.territory] = { ...(group.preselect || {}) };
  }
  if (!doc) return Promise.resolve(preselect);
  const pending = (groups || []).filter((group) => (group?.hits || 0) > 0);
  if (!pending.length) return Promise.resolve(preselect);
  return new Promise((resolve) => {
    const { root, panel } = shell(doc, 'Choose AA casualties', { aaCasualties: '1' });
    const msg = doc.createElement('p');
    msg.className = 'tr-confirm-message';
    msg.textContent = 'Choose which aircraft AA shoots down';
    panel.appendChild(msg);
    const picks = {};
    for (const group of pending) {
      picks[group.territory] = { ...(group.preselect || {}) };
      const block = doc.createElement('div');
      block.className = 'tr-confirm-list';
      block.dataset.aaTerritory = group.territory;
      const title = doc.createElement('p');
      title.className = 'tr-confirm-message';
      title.textContent = `${group.territory}: ${group.hits} hit${group.hits === 1 ? '' : 's'}`;
      block.appendChild(title);
      const count = doc.createElement('p');
      count.className = 'tr-confirm-message';
      count.dataset.aaCount = group.territory;
      block.appendChild(count);
      for (const craft of group.aircraft || []) {
        const row = doc.createElement('div');
        row.className = 'tr-aa-step';
        const name = doc.createElement('span');
        name.textContent = unitWord(craft.type, craft.quantity);
        const minus = button(doc, '−', 'cancel', { aaDelta: '-1', aaType: craft.type, aaTerritory: group.territory });
        const value = doc.createElement('span');
        value.dataset.aaValue = `${group.territory}:${craft.type}`;
        const plus = button(doc, '+', 'cancel', { aaDelta: '1', aaType: craft.type, aaTerritory: group.territory });
        row.appendChild(name);
        row.appendChild(minus);
        row.appendChild(value);
        row.appendChild(plus);
        block.appendChild(row);
      }
      panel.appendChild(block);
    }
    const actions = doc.createElement('div');
    actions.className = 'tr-confirm-actions';
    const confirm = button(doc, 'Confirm', 'ok', { aaChoice: 'confirm' });
    actions.appendChild(confirm);
    panel.appendChild(actions);
    const paint = () => {
      let ready = true;
      for (const group of pending) {
        const selected = Object.values(picks[group.territory] || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
        const node = root.querySelector(`[data-aa-count="${cssEscape(group.territory)}"]`);
        if (node) node.textContent = `${selected}/${group.hits}`;
        if (selected !== group.hits) ready = false;
        for (const craft of group.aircraft || []) {
          const value = root.querySelector(`[data-aa-value="${cssEscape(`${group.territory}:${craft.type}`)}"]`);
          if (value) value.textContent = String(picks[group.territory]?.[craft.type] || 0);
        }
      }
      confirm.disabled = !ready;
    };
    root.addEventListener('click', (event) => {
      const target = event.target?.closest?.('[data-aa-delta]');
      if (!target) return;
      const territory = target.dataset.aaTerritory;
      const type = target.dataset.aaType;
      const delta = Number(target.dataset.aaDelta) || 0;
      const group = pending.find((row) => row.territory === territory);
      if (!group || !type) return;
      const have = (group.aircraft || []).find((row) => row.type === type)?.quantity || 0;
      const current = picks[territory][type] || 0;
      const next = Math.max(0, Math.min(have, current + delta));
      const total = Object.entries(picks[territory]).reduce((sum, [key, n]) => (
        sum + (key === type ? 0 : (Number(n) || 0))
      ), 0);
      if (total + next > group.hits) return;
      picks[territory][type] = next;
      paint();
    });
    confirm.addEventListener('click', () => {
      root.remove();
      resolve(picks);
    });
    doc.body.appendChild(root);
    paint();
    confirm.focus();
  });
}

function cssEscape(value) {
  if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value);
  return String(value).replace(/"/g, '\\"');
}

export function flyoverLossLines(summary, players) {
  const lines = [];
  for (const row of summary || []) {
    const who = (players || []).find((player) => player?.id === row.owner);
    const name = who?.name || who?.displayName || 'Player';
    if (row.losses && Object.keys(row.losses).length) {
      const line = formatAaKilledLine(row.losses, row.territory, name);
      if (line) lines.push(line);
    } else {
      lines.push(`No aircraft lost - ${row.territory}`);
    }
  }
  return lines;
}

export function showFlyoverLosses(summary, players) {
  const lines = flyoverLossLines(summary, players);
  const doc = docOf();
  if (!doc || !lines.length) return Promise.resolve(lines);
  return new Promise((resolve) => {
    const { root, panel } = shell(doc, 'AA losses', { aaLosses: '1' });
    const msg = doc.createElement('p');
    msg.className = 'tr-confirm-message';
    msg.textContent = 'AA losses';
    const list = doc.createElement('ul');
    list.className = 'tr-confirm-list';
    for (const line of lines) {
      const item = doc.createElement('li');
      item.textContent = line;
      list.appendChild(item);
    }
    const actions = doc.createElement('div');
    actions.className = 'tr-confirm-actions';
    const ok = button(doc, 'Continue', 'ok', { aaChoice: 'continue' });
    actions.appendChild(ok);
    panel.appendChild(msg);
    panel.appendChild(list);
    panel.appendChild(actions);
    doc.body.appendChild(root);
    ok.addEventListener('click', () => {
      root.remove();
      resolve(lines);
    });
    ok.focus();
  });
}

export async function presentFlyoverAa(gameState, unitDefs) {
  if (!gameState?.prepareFlyoverAa) return null;
  const plan = gameState.prepareFlyoverAa(unitDefs) || [];
  if (!plan.length) {
    gameState.commitFlyoverAa?.({});
    return null;
  }
  let choices = {};
  if (plan.some((group) => group.hits > 0) && gameState.currentPlayer?.isAI !== true) {
    choices = await confirmFlyoverCasualties(plan, unitDefs);
  }
  const summary = gameState.commitFlyoverAa(choices, unitDefs) || [];
  if (gameState.currentPlayer?.isAI !== true && summary.length) {
    await showFlyoverLosses(summary, gameState.players);
  }
  return summary;
}

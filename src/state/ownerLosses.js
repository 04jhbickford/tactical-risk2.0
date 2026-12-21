// One loss reading for the Discord turn ping and the in-game Log.
// Facts come from turnEvents already on the game. The ping lists only the
// recipient's own units and territories. The log names every owner.

import { formatUnitName } from '../utils/unitNames.js';

const UNIT_LINE_ORDER = [
  'infantry',
  'garrison',
  'mechanizedInfantry',
  'artillery',
  'armour',
  'tank',
  'carrier',
  'fighter',
  'tacticalBomber',
  'bomber',
  'battleship',
  'cruiser',
  'destroyer',
  'submarine',
  'transport',
  'transportPlane',
  'aaGun',
  'factory',
];

export const NO_UNITS_LINE = '-No units lost';
export const NO_TERRITORIES_LINE = '-No territories lost';

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function unitOrder(type) {
  const idx = UNIT_LINE_ORDER.indexOf(type);
  return idx === -1 ? UNIT_LINE_ORDER.length : idx;
}

function pluralUnit(name, n) {
  if (!name) return '';
  if (n === 1) return name;
  if (name === 'Infantry' || name === 'Artillery') return name;
  if (/s$/i.test(name)) return name;
  return `${name}s`;
}

function addTypes(bucket, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  for (const [type, value] of Object.entries(raw)) {
    const n = Number(value) || 0;
    if (!type || n <= 0) continue;
    bucket[type] = (bucket[type] || 0) + n;
  }
}

export function formatUnitCountList(types, { marked = true } = {}) {
  const rows = Object.entries(types || {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => unitOrder(a[0]) - unitOrder(b[0]) || a[0].localeCompare(b[0]));
  return rows.map(([type, n]) => {
    const word = pluralUnit(formatUnitName(type), n);
    return marked ? `${n}x ${word}` : `${n} ${word}`;
  }).join(', ');
}

function playerName(players, id) {
  const key = clean(id);
  const row = (players || []).find((player) => player && (
    clean(player.id) === key || clean(player.oderId) === key
  ));
  return clean(row?.name || row?.displayName) || key;
}

// Combat rows, plus aircraft lost outside combat. Each fact names the owner
// of the units, the place, and the turn the loss was recorded on.
export function ownerLossFacts(events, { players = [] } = {}) {
  const rows = Array.isArray(events)
    ? events.filter((ev) => ev && typeof ev === 'object' && ev.undone !== true)
    : [];
  const facts = [];
  const index = new Map();
  const push = (fact) => {
    const key = [
      fact.round,
      fact.turnOwnerId,
      fact.ownerId,
      fact.place,
      fact.phase,
    ].join('\n');
    let group = index.get(key);
    if (!group) {
      group = { ...fact, types: {} };
      index.set(key, group);
      facts.push(group);
    }
    addTypes(group.types, fact.types);
  };

  const captureByPlace = new Map();
  for (const ev of rows) {
    if (ev.type !== 'territory_captured') continue;
    const territory = clean(ev.territory);
    if (!territory) continue;
    captureByPlace.set(territory, {
      takerId: clean(ev.toPlayer) || clean(ev.playerId),
      fromId: clean(ev.fromPlayer),
    });
  }

  for (const ev of rows) {
    if (ev.type === 'air_destroyed') {
      const ownerId = clean(ev.playerId);
      const round = Math.max(1, Number(ev.round) || 1);
      const turnOwnerId = clean(ev.turnOwnerId) || ownerId;
      const phase = clean(ev.phaseName) || 'Non-Combat Movement';
      if (ev.collapsed) {
        const types = {};
        for (const row of ev.units || []) {
          const type = clean(row?.type);
          const qty = Number(row?.quantity) || 0;
          if (!type || qty <= 0) continue;
          types[type] = (types[type] || 0) + qty;
        }
        push({
          round,
          turnOwnerId,
          ownerId,
          ownerName: playerName(players, ownerId),
          place: '',
          phase,
          types,
        });
        continue;
      }
      for (const row of ev.units || []) {
        const place = clean(row?.territory);
        const type = clean(row?.type);
        const qty = Number(row?.quantity) || 0;
        const owner = clean(row?.owner) || ownerId;
        if (!place || !type || qty <= 0 || !owner) continue;
        push({
          round,
          turnOwnerId,
          ownerId: owner,
          ownerName: playerName(players, owner),
          place,
          phase,
          types: { [type]: qty },
        });
      }
      continue;
    }
    if (ev.type === 'aa_flyover') {
      const ownerId = clean(ev.attackerId) || clean(ev.playerId);
      const round = Math.max(1, Number(ev.round) || 1);
      const place = clean(ev.territory);
      if (!ownerId || !place) continue;
      push({
        round,
        turnOwnerId: clean(ev.turnOwnerId) || ownerId,
        ownerId,
        ownerName: playerName(players, ownerId),
        place,
        phase: clean(ev.phaseName) || 'Combat Movement',
        types: ev.attackerLosses,
      });
      continue;
    }
    if (ev.type !== 'combat') continue;
    const place = clean(ev.territory);
    if (!place) continue;
    const round = Math.max(1, Number(ev.round) || 1);
    const capture = captureByPlace.get(place);
    const attackerId = clean(ev.attackerId) || clean(ev.playerId) || capture?.takerId || '';
    const defenderId = clean(ev.defenderId) || capture?.fromId || '';
    const turnOwnerId = clean(ev.turnOwnerId) || attackerId;
    if (attackerId) {
      push({
        round,
        turnOwnerId,
        ownerId: attackerId,
        ownerName: playerName(players, attackerId),
        place,
        phase: 'Conduct Combat',
        types: ev.attackerLosses,
      });
    }
    if (defenderId) {
      push({
        round,
        turnOwnerId,
        ownerId: defenderId,
        ownerName: playerName(players, defenderId),
        place,
        phase: 'Conduct Combat',
        types: ev.defenderLosses,
      });
    }
  }
  return facts.filter((fact) => formatUnitCountList(fact.types));
}

export function territoriesLostBy(events, recipientId) {
  const id = clean(recipientId);
  const rows = Array.isArray(events) ? events : [];
  const out = [];
  const seen = new Set();
  for (const ev of rows) {
    if (!ev || ev.undone === true || ev.type !== 'territory_captured') continue;
    if (!id || clean(ev.fromPlayer) !== id) continue;
    const name = clean(ev.territory);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      territory: name,
      takerId: clean(ev.toPlayer) || clean(ev.playerId),
    });
  }
  return out;
}

// Ping: the recipient is the owner, so the line does not repeat their name.
export function formatPingUnitLine(types, place) {
  const counts = formatUnitCountList(types, { marked: true });
  if (!counts) return '';
  const where = clean(place);
  return where ? `-${counts} lost ${where}` : `-${counts} lost`;
}

export function formatPingTerritoryLine(territory, takerName) {
  const name = clean(territory);
  if (!name) return '';
  const who = clean(takerName);
  return who ? `-${name} lost to ${who}` : `-${name} lost`;
}

function lossNameList(types) {
  const text = formatUnitCountList(types, { marked: false });
  if (!text) return [];
  return text.split(', ').filter(Boolean);
}

export function formatAaKilledLine(types, place, ownerName) {
  const names = lossNameList(types);
  if (!names.length) return '';
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
  const who = clean(ownerName);
  const owned = who ? `${list} (${who})` : list;
  const where = clean(place);
  return where ? `AA killed ${owned} - ${where}` : `AA killed ${owned}`;
}

export function flyoverAaPhase(event) {
  const named = clean(event?.phaseName);
  if (named) return named;
  return event?.phase === 'non_combat_move' ? 'Non-Combat Movement' : 'Combat Movement';
}

// Flyover AA uses the same sentence as AA in a battle, with the owner.
export function flyoverAaLogLines(events, players = []) {
  const lines = [];
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || ev.undone === true || ev.type !== 'aa_flyover') continue;
    const place = clean(ev.territory);
    const ownerId = clean(ev.attackerId) || clean(ev.playerId);
    if (!place || !ownerId) continue;
    const line = formatAaKilledLine(ev.attackerLosses, place, playerName(players, ownerId));
    if (!line) continue;
    lines.push({
      round: Math.max(1, Number(ev.round) || 1),
      turnOwnerId: clean(ev.turnOwnerId) || ownerId,
      phase: flyoverAaPhase(ev),
      place,
      line,
    });
  }
  return lines;
}

export function formatVolleyLine(n, sides, place) {
  const bits = [];
  for (const side of sides || []) {
    const counts = formatUnitCountList(side?.types, { marked: false });
    if (!counts) continue;
    bits.push(`${clean(side?.name) || 'Player'} lost ${counts}`);
  }
  if (!bits.length) return '';
  const where = clean(place);
  const body = `Volley ${Math.max(1, Number(n) || 1)}: ${bits.join(' / ')}`;
  return where ? `${body} - ${where}` : body;
}

// One territory at a time: AA kills, then each volley, then the next territory.
export function chronologicalCasualtyLines(events, players = []) {
  const lines = [];
  const seen = new Set();
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || ev.undone === true || ev.type !== 'combat' || !Array.isArray(ev.casualtyOrder)) continue;
    const place = clean(ev.territory);
    const round = Math.max(1, Number(ev.round) || 1);
    const turnOwnerId = clean(ev.turnOwnerId) || clean(ev.attackerId) || clean(ev.playerId);
    const key = `${round}\n${place}\n${turnOwnerId}`;
    if (!place || seen.has(key)) continue;
    seen.add(key);
    const attackerId = clean(ev.attackerId) || clean(ev.playerId);
    const defenderId = clean(ev.defenderId);
    for (const step of ev.casualtyOrder) {
      let line = '';
      if (step?.kind === 'aa') {
        line = formatAaKilledLine(step.losses, place, playerName(players, attackerId));
      }
      else if (step?.kind === 'volley') {
        const sides = [{ name: playerName(players, attackerId), types: step.attackerLosses }];
        const extra = Array.isArray(step.sides) && step.sides.length
          ? step.sides
          : [{ ownerId: defenderId, losses: step.defenderLosses }];
        for (const side of extra) {
          sides.push({
            name: playerName(players, side.ownerId || side.id),
            types: side.losses || side.types,
          });
        }
        line = formatVolleyLine(step.n, sides, place);
      }
      if (!line) continue;
      lines.push({
        round,
        turnOwnerId: clean(ev.turnOwnerId) || attackerId,
        phase: 'Conduct Combat',
        place,
        line,
      });
    }
  }
  return lines;
}

// Log: the owner is in the sentence. "DNE lost 1 Bomber - West Mediterranean Sea Zone".
export function formatLogLossLine(ownerName, types, place) {
  const counts = formatUnitCountList(types, { marked: false });
  if (!counts) return '';
  const who = clean(ownerName) || 'Player';
  const where = clean(place);
  return where ? `${who} lost ${counts} - ${where}` : `${who} lost ${counts}`;
}

export function formatPingOwnLossSummary(events, {
  recipientId = '',
  players = [],
  takerName = null,
} = {}) {
  const id = clean(recipientId);
  const facts = ownerLossFacts(events, { players }).filter((fact) => !id || fact.ownerId === id);
  const unitLines = facts.map((fact) => formatPingUnitLine(fact.types, fact.place)).filter(Boolean);
  const territoryLines = territoriesLostBy(events, id).map((row) => formatPingTerritoryLine(
    row.territory,
    typeof takerName === 'function' ? takerName(row.takerId) : '',
  )).filter(Boolean);
  return [
    ...(unitLines.length ? unitLines : [NO_UNITS_LINE]),
    ...(territoryLines.length ? territoryLines : [NO_TERRITORIES_LINE]),
  ].join('\n');
}

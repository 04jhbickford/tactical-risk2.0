// Past battles from diceBatches and combat events. Read-only.

export function dieIsHit(need, face) {
  if (need == null || need === '') return null;
  const n = Number(need);
  const f = Number(face);
  if (!Number.isFinite(n) || !Number.isFinite(f)) return null;
  return f <= n;
}

function sideList(battle, side) {
  if (side === 'defender') return battle.defender;
  return battle.attacker;
}

function optionalNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function firstNumber(...values) {
  for (const value of values) {
    const n = optionalNumber(value);
    if (n != null) return n;
  }
  return null;
}

function battleKey(parts) {
  return [
    parts.territory || 'Unknown territory',
    parts.hasTurn ? parts.turn : 'na',
    Number(parts.battleRound) || 1,
    parts.attackerId || '',
  ].join('|');
}

function blankBattle(parts) {
  const hasTurn = parts.hasTurn === true;
  return {
    key: parts.key,
    territory: parts.territory || 'Unknown territory',
    round: hasTurn ? parts.turn : 0,
    hasTurn,
    battleRound: Number(parts.battleRound) || 1,
    turnIndex: null,
    battleOrder: null,
    ts: null,
    seq: null,
    seen: null,
    attackerId: parts.attackerId || '',
    attacker: [],
    defender: [],
  };
}

function noteMeta(battle, meta) {
  const turnIndex = optionalNumber(meta.turnIndex);
  if (turnIndex != null) {
    battle.turnIndex = battle.turnIndex == null ? turnIndex : Math.max(battle.turnIndex, turnIndex);
  }
  const battleOrder = optionalNumber(meta.battleOrder);
  if (battleOrder != null) {
    battle.battleOrder = battle.battleOrder == null ? battleOrder : Math.min(battle.battleOrder, battleOrder);
  }
  const ts = optionalNumber(meta.ts);
  if (ts != null) battle.ts = battle.ts == null ? ts : Math.min(battle.ts, ts);
  const seq = optionalNumber(meta.seq);
  if (seq != null) battle.seq = battle.seq == null ? seq : Math.min(battle.seq, seq);
  const seen = optionalNumber(meta.seen);
  if (seen != null) battle.seen = battle.seen == null ? seen : Math.min(battle.seen, seen);
  if (meta.attackerId && !battle.attackerId) battle.attackerId = String(meta.attackerId);
  if (meta.hasTurn) battle.hasTurn = true;
}

function pushDie(battle, side, die) {
  const face = Number(die?.face);
  if (!Number.isInteger(face) || face < 1 || face > 6) return;
  const need = die?.need == null || die?.need === '' ? null : Number(die.need);
  const hit = die?.hit == null ? dieIsHit(need, face) : !!die.hit;
  sideList(battle, side).push({
    unit: die?.unit || '',
    face,
    need: Number.isFinite(need) ? need : null,
    hit,
  });
}

function sameRound(battle, parts) {
  return battle.territory === parts.territory
    && battle.hasTurn === parts.hasTurn
    && battle.round === (parts.hasTurn ? parts.turn : 0)
    && battle.battleRound === (Number(parts.battleRound) || 1);
}

function ensure(map, parts) {
  if (!parts.attackerId) {
    const matches = [];
    for (const battle of map.values()) {
      if (sameRound(battle, parts)) matches.push(battle);
    }
    if (matches.length === 1) {
      noteMeta(matches[0], parts);
      return matches[0];
    }
  }
  const key = battleKey(parts);
  if (!map.has(key)) map.set(key, blankBattle({ ...parts, key }));
  const battle = map.get(key);
  noteMeta(battle, parts);
  return battle;
}

function mergeOrphanSides(map) {
  const orphans = [...map.entries()].filter(([, battle]) => !battle.attackerId);
  for (const [key, orphan] of orphans) {
    const matches = [...map.values()].filter((battle) => battle !== orphan
      && battle.attackerId
      && sameRound(battle, {
        territory: orphan.territory,
        hasTurn: orphan.hasTurn,
        turn: orphan.round,
        battleRound: orphan.battleRound,
      }));
    if (matches.length !== 1) continue;
    const dest = matches[0];
    if (!dest.attacker.length) dest.attacker.push(...orphan.attacker);
    if (!dest.defender.length) dest.defender.push(...orphan.defender);
    noteMeta(dest, orphan);
    map.delete(key);
  }
}

function legacyOrder(a, b) {
  return (Number(a.round) || 0) - (Number(b.round) || 0)
    || (Number(a.battleRound) || 0) - (Number(b.battleRound) || 0)
    || String(a.territory).localeCompare(String(b.territory));
}

function compareGroups(a, b) {
  if (a.round !== b.round) return b.round - a.round;
  if (a.turnIndex != null && b.turnIndex != null && a.turnIndex !== b.turnIndex) {
    return b.turnIndex - a.turnIndex;
  }
  if (a.battleOrder != null && b.battleOrder != null && a.battleOrder !== b.battleOrder) {
    return b.battleOrder - a.battleOrder;
  }
  if (a.ts != null && b.ts != null && a.ts !== b.ts) return b.ts - a.ts;
  if (a.seq != null && b.seq != null && a.seq !== b.seq) return b.seq - a.seq;
  const seen = (b.seen ?? 0) - (a.seen ?? 0);
  if (seen) return seen;
  return String(a.territory).localeCompare(String(b.territory));
}

function absorbMin(group, field, value) {
  if (value == null) return;
  group[field] = group[field] == null ? value : Math.min(group[field], value);
}

// Newest battle first: game round, then player turn, then the battle's
// place in that turn. Combat rounds of one battle stay together, 1 then
// 2 then 3. A record with no turn stays in the old order, after these.
export function orderPastBattles(rows) {
  const turned = [];
  const plain = [];
  for (const row of rows || []) {
    if (row?.hasTurn) turned.push(row);
    else plain.push(row);
  }
  const attackersByPlace = new Map();
  for (const row of turned) {
    if (!row.attackerId) continue;
    const place = `${row.territory}|${row.round}`;
    if (!attackersByPlace.has(place)) attackersByPlace.set(place, new Set());
    attackersByPlace.get(place).add(row.attackerId);
  }
  for (const row of turned) {
    if (row.attackerId) continue;
    const ids = attackersByPlace.get(`${row.territory}|${row.round}`);
    if (ids && ids.size === 1) row.attackerId = [...ids][0];
  }
  const groups = new Map();
  for (const row of turned) {
    const key = [row.territory, row.round, row.attackerId || ''].join('|');
    let group = groups.get(key);
    if (!group) {
      group = {
        territory: row.territory,
        round: row.round,
        turnIndex: null,
        battleOrder: null,
        ts: null,
        seq: null,
        seen: null,
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row);
    if (row.turnIndex != null) {
      group.turnIndex = group.turnIndex == null ? row.turnIndex : Math.max(group.turnIndex, row.turnIndex);
    }
    absorbMin(group, 'battleOrder', row.battleOrder);
    absorbMin(group, 'ts', row.ts);
    absorbMin(group, 'seq', row.seq);
    absorbMin(group, 'seen', row.seen);
  }
  const out = [];
  const ordered = [...groups.values()].sort(compareGroups);
  for (const group of ordered) {
    group.rows.sort((a, b) => (a.battleRound - b.battleRound) || ((a.seen ?? 0) - (b.seen ?? 0)));
    out.push(...group.rows);
  }
  plain.sort(legacyOrder);
  out.push(...plain);
  return out;
}

export function battlesFromDiceSources({ batches = [], events = [] } = {}) {
  const map = new Map();
  let seen = 0;
  const take = (source) => {
    seen += 1;
    const turn = firstNumber(source.turn, source.round);
    return {
      hasTurn: turn != null,
      turn: turn ?? 0,
      turnIndex: firstNumber(source.turnIndex, source.playerIndex),
      battleOrder: optionalNumber(source.battleOrder),
      ts: optionalNumber(source.ts),
      seq: optionalNumber(source.seq),
      seen,
      attackerId: source.attackerId || '',
    };
  };
  for (const batch of batches || []) {
    const territory = batch?.territory || null;
    const meta = take({
      round: batch?.round,
      turnIndex: firstNumber(batch?.turnIndex, batch?.playerIndex),
      battleOrder: batch?.battleOrder,
      ts: batch?.ts,
      seq: batch?.seq,
      attackerId: batch?.side === 'defender'
        ? (batch?.attackerId || '')
        : (batch?.attackerId || batch?.playerSeat || ''),
    });
    const battle = ensure(map, {
      ...meta,
      territory: territory || 'Unknown territory',
      battleRound: batch?.battleRound || 1,
    });
    const side = batch?.side === 'defender' ? 'defender' : 'attacker';
    for (const die of batch?.dice || []) pushDie(battle, side, die);
  }
  for (const event of events || []) {
    const kind = event?.kind;
    if (kind !== 'combat' && kind !== 'aa') continue;
    const payload = event?.payload || {};
    const territory = event?.territory || payload.territory || null;
    if (!territory) continue;
    const meta = take({
      turn: firstNumber(event?.turn, payload.round),
      turnIndex: firstNumber(event?.turnIndex, event?.playerIndex, payload.turnIndex, payload.playerIndex),
      battleOrder: firstNumber(event?.battleOrder, payload.battleOrder),
      ts: event?.ts,
      seq: firstNumber(event?.seq, payload.seq),
      attackerId: event?.playerId || payload.playerId || '',
    });
    const battle = ensure(map, {
      ...meta,
      territory,
      battleRound: payload.roundIndex || payload.battleRound || 1,
    });
    const attack = payload.attackDice || payload.attackerDice || [];
    const defense = payload.defenseDice || payload.defenderDice || [];
    if (attack.length || defense.length) {
      if (!battle.attacker.length) for (const die of attack) pushDie(battle, 'attacker', die);
      if (!battle.defender.length) for (const die of defense) pushDie(battle, 'defender', die);
      continue;
    }
    // Number-only telemetry. Faces without a stored need.
    if (!battle.attacker.length) {
      for (const face of payload.attackRolls || []) pushDie(battle, 'attacker', { face, need: null, hit: null });
    }
    if (!battle.defender.length) {
      for (const face of payload.defenseRolls || []) pushDie(battle, 'defender', { face, need: null, hit: null });
    }
  }
  mergeOrphanSides(map);
  return orderPastBattles([...map.values()]);
}

export function hitCount(dice) {
  return (dice || []).reduce((sum, die) => sum + (die?.hit ? 1 : 0), 0);
}

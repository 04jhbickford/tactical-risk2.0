// V2.81.57-unified.123 — regression for the pre-.121 online push-failure log:
// a non-active client must not push someone else's turn, a failed push must
// log the real version and active flag, and exhausted retries must stop.
// Run: node tools/test-unified-123-push-failure.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.123';

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const {
  canPushFromConfirmedSeat,
  confirmedSeatFromPlayer,
  planRejectedSave,
} = await import(pathToFileURL(join(root, 'src/multiplayer/syncAuthority.js')).href);
const { syncDebugLogDetails } = await import(pathToFileURL(join(root, 'src/multiplayer/syncDebugLog.js')).href);

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.123', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .123', html.includes(`content="${STAMP}"`));
}

const dne = 'dne-uid';
const robert = 'robert-uid';
const dneSeat = confirmedSeatFromPlayer({ oderId: dne, isAI: false }, 3);
const robertSeat = confirmedSeatFromPlayer({ oderId: robert, isAI: false }, 4);

console.log('=== non-active client does not push ===');
{
  check('DNE cannot push while Robert holds the confirmed seat',
    canPushFromConfirmedSeat({
      confirmedSeat: robertSeat,
      userId: dne,
      hasAIAuthority: false,
    }) === false);
  check('DNE can still push the handoff that ends DNE\'s own turn',
    canPushFromConfirmedSeat({
      confirmedSeat: dneSeat,
      userId: dne,
      hasAIAuthority: false,
    }) === true);
  check('host without the confirmed seat cannot push a human opponent',
    canPushFromConfirmedSeat({
      confirmedSeat: robertSeat,
      userId: 'host-uid',
      hasAIAuthority: true,
    }) === false);

  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  const syncSrc = readFileSync(join(root, 'src/multiplayer/syncManager.js'), 'utf8');
  check('live subscribe pushes only when the confirmed seat authorizes it',
    mainSrc.includes('syncManager.canPushLocalChange()')
    && syncSrc.includes('canPushFromConfirmedSeat({'));
}

console.log('=== failed push logs real version and active flag ===');
{
  const syncSrc = readFileSync(join(root, 'src/multiplayer/syncManager.js'), 'utf8');
  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  const failedAt = syncSrc.indexOf("this._notifyListeners('push_failed'");
  const failed = failedAt >= 0 ? syncSrc.slice(failedAt, failedAt + 500) : '';
  check('push_failed payload carries version and isActivePlayer',
    failed.includes('version: this.localVersion')
    && failed.includes('isActivePlayer: this.checkIsActivePlayer()')
    && failed.includes('currentPlayerId:'));
  const exhaustedAt = syncSrc.indexOf("this._notifyListeners('push_exhausted'");
  const exhausted = exhaustedAt >= 0 ? syncSrc.slice(exhaustedAt, exhaustedAt + 400) : '';
  check('push_exhausted payload carries version and isActivePlayer',
    exhausted.includes('version: this.localVersion')
    && exhausted.includes('isActivePlayer: this.checkIsActivePlayer()'));
  const sync = {
    localVersion: 2,
    checkIsActivePlayer() { return false; },
  };
  const confirmed = syncDebugLogDetails('seat_push_confirmed', {
    previousSeatId: 'host',
    currentPlayerId: robert,
  }, sync);
  check('seat_push_confirmed logs the real sync version and waiting flag',
    confirmed.version === 2 && confirmed.isActivePlayer === false && confirmed.currentPlayerId === robert,
    confirmed);
  const zero = syncDebugLogDetails('state_updated', {
    version: 0,
    currentPlayerId: robert,
    isActivePlayer: false,
  }, { localVersion: 9, checkIsActivePlayer() { return true; } });
  check('debug log preserves version 0 and isActivePlayer false',
    zero.version === 0 && zero.isActivePlayer === false, zero);
  const stale = syncDebugLogDetails('turn_save_blocked', {
    notice: 'Could not save your turn — the match has moved on.',
  }, sync);
  check('an event with no version falls back to the local sync version',
    stale.version === 2 && stale.isActivePlayer === false, stale);
  const line = Object.entries(confirmed).map(([k, v]) => `${k}=${v}`).join(', ');
  check('the debug line never prints version=undefined',
    line.includes('version=2') && !line.includes('undefined'), line);
}

console.log('=== exhausted retries stop and stay bounded ===');
{
  const retry = planRejectedSave({
    kind: 'error',
    attempt: 1,
    maxAttempts: 3,
    localVersion: 413,
  });
  const lastRetry = planRejectedSave({
    kind: 'error',
    attempt: 3,
    maxAttempts: 3,
    localVersion: 413,
  });
  const extra = planRejectedSave({
    kind: 'error',
    attempt: 4,
    maxAttempts: 3,
    localVersion: 413,
    alreadyPushedAgain: false,
  });
  const giveUp = planRejectedSave({
    kind: 'error',
    attempt: 5,
    maxAttempts: 3,
    localVersion: 413,
    alreadyPushedAgain: true,
  });
  check('first failures retry a bounded number of times',
    retry.action === 'retry' && lastRetry.action === 'push-local');
  check('one extra local push is allowed, then the client stops',
    extra.action === 'push-local' && giveUp.action === 'keep-local');
  check('exhaust does not force-reload over the local turn',
    giveUp.forceReload === false);

  const syncSrc = readFileSync(join(root, 'src/multiplayer/syncManager.js'), 'utf8');
  const retryStart = syncSrc.indexOf('async _runPushWithRetry()');
  const retryEnd = syncSrc.indexOf('async _pushOnce()');
  const body = retryStart >= 0 && retryEnd > retryStart ? syncSrc.slice(retryStart, retryEnd) : '';
  check('retry loop is attempt-capped, not a 15s forever loop',
    body.includes('MAX_ATTEMPTS')
    && body.includes('planRejectedSave(')
    && body.includes("plan.action === 'keep-local'") === false
    && body.includes("this._notifyListeners('push_exhausted'"));
  check('a non-authorized client returns before writing',
    syncSrc.includes('if (!this.canPushLocalChange()) return false;'));
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.123 push-failure checks passed');

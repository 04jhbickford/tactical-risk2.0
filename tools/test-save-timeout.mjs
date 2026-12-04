import { PUSH_TRANSACTION_TIMEOUT_MS, withTimeout } from '../src/multiplayer/pushTimeout.js';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let passed = 0;
let failed = 0;

function assert(condition, msg) {
  if (condition) {
    console.log(`ok  : ${msg}`);
    passed++;
  } else {
    console.log(`FAIL: ${msg}`);
    failed++;
  }
}

async function runTests() {
  // Test 1: Never-settling promise times out
  const start = Date.now();
  try {
    const neverResolve = new Promise(() => {});
    await withTimeout(neverResolve, 50, 'Test Timeout');
    assert(false, 'Test 1: Should have timed out');
  } catch (err) {
    const elapsed = Date.now() - start;
    assert(err.code === 'push-timeout', `Test 1: Error code is 'push-timeout'`);
    assert(elapsed >= 40 && elapsed < 200, `Test 1: Timeout occurred around 50ms (took ${elapsed}ms)`);
  }

  // Test 2: Promise resolving before timeout succeeds
  try {
    const resolvable = new Promise(resolve => setTimeout(() => resolve('success'), 10));
    const val = await withTimeout(resolvable, 500, 'Test Resolve');
    assert(val === 'success', `Test 2: Resolved with value 'success'`);
  } catch (err) {
    assert(false, `Test 2: Should have resolved, got error: ${err.message}`);
  }

  // Test 3: Promise rejecting before timeout propagates original error
  try {
    const rejectable = new Promise((_, reject) => setTimeout(() => reject(new Error('original')), 10));
    await withTimeout(rejectable, 500, 'Test Reject');
    assert(false, `Test 3: Should have rejected`);
  } catch (err) {
    assert(err.message === 'original', `Test 3: Propagates original error message`);
    assert(err.code !== 'push-timeout', `Test 3: Does not have timeout code`);
  }

  // Test 4: Check syncManager.js for import and usage
  const syncManagerPath = join(__dirname, '..', 'src', 'multiplayer', 'syncManager.js');
  let content;
  try {
    content = readFileSync(syncManagerPath, 'utf-8');
  } catch (e) {
    assert(false, `Test 4: Could not read syncManager.js`);
    return;
  }

  const importLine = "import { PUSH_TRANSACTION_TIMEOUT_MS, withTimeout } from './pushTimeout.js';";
  assert(content.includes(importLine), `Test 4: Import line present`);

  const pushOnceMatch = content.match(/async _pushOnce\(\) \{[\s\S]*?\n  \}/);
  if (pushOnceMatch) {
    const methodBody = pushOnceMatch[0];
    const withTimeoutIndex = methodBody.indexOf('withTimeout(');
    const runTransactionIndex = methodBody.indexOf('runTransaction(');
    
    // We need to ensure that in the specific call, withTimeout wraps runTransaction.
    // The regex might catch multiple calls if not careful, but _pushOnce is unique.
    // Check if 'withTimeout(' appears before 'runTransaction(' in the context of the transaction call.
    // A simple check: does the string "withTimeout(runTransaction" exist?
    const hasWrap = methodBody.includes('withTimeout(runTransaction');
    
    assert(hasWrap, `Test 4: _pushOnce wraps runTransaction with withTimeout`);
  } else {
    assert(false, `Test 4: Could not find _pushOnce method`);
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  
  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTests().catch(err => {
  console.log('FAIL: ' + err.message);
  process.exit(1);
});

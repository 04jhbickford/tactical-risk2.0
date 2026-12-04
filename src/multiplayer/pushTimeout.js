export const PUSH_TRANSACTION_TIMEOUT_MS = 15000;

export function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const e = new Error(`${label} timed out after ${ms}ms`);
      e.code = 'push-timeout';
      reject(e);
    }, ms);

    Promise.resolve(promise).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

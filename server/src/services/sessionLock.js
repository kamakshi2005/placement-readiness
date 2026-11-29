// One request at a time per interview session (in this server process). Phase 4: writing a follow-up
// can take up to 15 s after an answer is saved; a double click or a second tab must wait and then see
// the session's new state instead of racing it. (Phase 6's job queue will replace in-process locks.)
const tails = new Map(); // sessionId -> promise of the last queued task

export function withSessionLock(sessionId, fn) {
  const key = String(sessionId);
  const prev = tails.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  tails.set(key, tail);
  tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  return run;
}

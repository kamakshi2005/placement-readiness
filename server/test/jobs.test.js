// Phase 6: the MongoDB job queue: claim, dedupe, backoff, failure, quota waiting, expired leases (restart).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, stopTestApp } from './helpers/testApp.js';
import Job from '../src/models/Job.js';
import { registerHandler, enqueue, claimJob, runJob, retryJob, QuotaWait, QUEUE, drain } from '../src/services/jobs/queue.js';

before(startTestApp);
after(stopTestApp);
beforeEach(() => Job.deleteMany({ type: /^t_/ }));

test('enqueue + claim + run: done, result stored, payload cleared', async () => {
  registerHandler('t_ok', async (p) => ({ doubled: p.n * 2 }));
  const j = await enqueue('t_ok', { n: 21, secret: 'resume text' });
  const claimed = await claimJob(['t_ok']);
  assert.equal(String(claimed._id), String(j._id));
  assert.equal(claimed.status, 'running');
  assert.equal(claimed.attempts, 1);
  assert.equal(await claimJob(['t_ok']), null, 'a running job is not claimed twice');
  assert.equal(await runJob(claimed), 'done');
  const after = await Job.findById(j._id).lean();
  assert.equal(after.status, 'done');
  assert.deepEqual(after.result, { doubled: 42 });
  assert.deepEqual(after.payload, {});
  assert.ok(after.finishedAt);
});

test('dedupe key: one active job per key; a new one after it finished', async () => {
  registerHandler('t_key', async () => 'x');
  const a = await enqueue('t_key', {}, { key: 'k1' });
  const b = await enqueue('t_key', {}, { key: 'k1' });
  assert.equal(String(a._id), String(b._id));
  await runJob(await claimJob(['t_key']));
  const c = await enqueue('t_key', {}, { key: 'k1' });
  assert.notEqual(String(c._id), String(a._id));
});

test('a failing job is retried with backoff, then failed after maxAttempts (payload kept for "try again")', async () => {
  let calls = 0;
  registerHandler('t_fail', async () => {
    calls++;
    throw new Error('boom');
  });
  const j = await enqueue('t_fail', { keep: 1 }, { maxAttempts: 2 });
  assert.equal(await runJob(await claimJob(['t_fail'])), 'retry');
  let doc = await Job.findById(j._id).lean();
  assert.equal(doc.status, 'queued');
  assert.ok(doc.runAt > new Date(Date.now() + QUEUE.backoffMs[0] - 1000), 'backoff delays the next attempt');
  assert.equal(await claimJob(['t_fail']), null, 'not due yet');
  assert.equal(await runJob(await claimJob(['t_fail'], new Date(Date.now() + 60_000))), 'failed');
  doc = await Job.findById(j._id).lean();
  assert.equal(doc.status, 'failed');
  assert.equal(doc.lastError, 'boom');
  assert.deepEqual(doc.payload, { keep: 1 });
  assert.equal(calls, 2);
  // "try again"
  await retryJob(j._id);
  assert.equal((await Job.findById(j._id).lean()).status, 'queued');
});

test('client errors (4xx) fail at once, without retries', async () => {
  registerHandler('t_409', async () => {
    throw Object.assign(new Error('already in progress'), { status: 409 });
  });
  await enqueue('t_409', {});
  assert.equal(await runJob(await claimJob(['t_409'])), 'failed');
});

test('daily quota: the job waits (no attempt used) and runs again after the reset', async () => {
  let quotaLeft = false;
  registerHandler('t_quota', async () => {
    if (!quotaLeft) throw new QuotaWait('Not enough quota today', new Date(Date.now() + 3600_000));
    return 'scored';
  });
  const j = await enqueue('t_quota', {});
  assert.equal(await runJob(await claimJob(['t_quota'])), 'waiting_quota');
  let doc = await Job.findById(j._id).lean();
  assert.equal(doc.status, 'waiting_quota');
  assert.equal(doc.attempts, 0);
  assert.equal(await claimJob(['t_quota']), null, 'not before the reset');
  quotaLeft = true;
  assert.equal(await runJob(await claimJob(['t_quota'], new Date(Date.now() + 2 * 3600_000))), 'done');
  // an HTTP 429 from llm.js counts as a quota wait too
  registerHandler('t_429', async () => {
    throw Object.assign(new Error("Today's free AI limit is used up"), { status: 429 });
  });
  await enqueue('t_429', {});
  assert.equal(await runJob(await claimJob(['t_429'])), 'waiting_quota');
});

test('restart / sleep: a running job whose lease expired is claimed again', async () => {
  registerHandler('t_lease', async () => 'ok');
  const j = await enqueue('t_lease', {});
  await claimJob(['t_lease']); // this "worker" dies without finishing
  assert.equal(await claimJob(['t_lease']), null, 'lease still valid');
  const later = new Date(Date.now() + QUEUE.leaseMs + 1000);
  const again = await claimJob(['t_lease'], later);
  assert.equal(String(again._id), String(j._id));
  assert.equal(again.attempts, 2);
  assert.equal(await runJob(again), 'done');
});

test('drain runs queued jobs through the worker', async () => {
  const seen = [];
  registerHandler('t_drain', async (p) => seen.push(p.i));
  for (let i = 0; i < 4; i++) await enqueue('t_drain', { i });
  await drain();
  assert.deepEqual(seen.sort(), [0, 1, 2, 3]);
  assert.equal(await Job.countDocuments({ type: 't_drain', status: 'done' }), 4);
});

// Phase 6: a small MongoDB-backed job queue with an in-process worker.
//
// Why MongoDB and not Redis: no extra service on the free tier, and jobs survive restarts and the free host's
// sleep (they are just documents; the worker picks them up when the server wakes).
//
// How it works:
// - enqueue() inserts a job (or returns the active one with the same dedupe key);
// - the worker polls every POLL_MS (and immediately after an enqueue), and CLAIMS a job with ONE atomic
//   findOneAndUpdate: queued and due, or running with an expired lease (its worker died);
// - while a handler runs, its lease is renewed; when it ends, the job is done (result stored) or retried with
//   exponential backoff, and failed after maxAttempts;
// - a daily-quota error (HTTP 429 from llm.js, or a handler's QuotaWait) parks the job as waiting_quota until
//   the next Pacific midnight, without using an attempt.
import Job from '../../models/Job.js';
import { msUntilReset } from '../aiQuota.js';

export const QUEUE = {
  pollMs: 1500,
  leaseMs: 120_000, // a handler that runs longer renews its lease every leaseMs / 3
  backoffMs: [5_000, 30_000, 120_000], // after attempt 1, 2, 3 ...
  // concurrency per job type (per-model pacing stays in llm.js)
  concurrency: { analysis: 1, questions: 1, score_session: 2, adaptive_step: 3, demo_cleanup: 1, default: 1 },
};

/** Thrown by a handler that must wait for the daily AI quota (e.g. scoring checks quota before starting). */
export class QuotaWait extends Error {
  constructor(message, runAt) {
    super(message);
    this.runAt = runAt;
  }
}

const handlers = new Map();
export function registerHandler(type, fn) {
  handlers.set(type, fn);
}

let wake = null; // resolves the worker's sleep early after an enqueue

/**
 * Add a job. With a `key`, an active job with the same key is returned instead of a duplicate.
 * @returns the job document (lean)
 */
export async function enqueue(type, payload = {}, { key, user, maxAttempts = 3, runAt } = {}) {
  try {
    const job = await Job.create({ type, payload, key, user, maxAttempts, ...(runAt && { runAt }) });
    wake?.();
    return job.toObject();
  } catch (e) {
    if (e.code === 11000 && key) {
      const active = await Job.findOne({ key, status: { $in: ['queued', 'running', 'waiting_quota'] } }).lean();
      if (active) return active;
      return enqueue(type, payload, { key, user, maxAttempts, runAt }); // finished in between: try again
    }
    throw e;
  }
}

/** The active job for a key, else the most recent finished one */
export async function jobForKey(key) {
  return (
    (await Job.findOne({ key, status: { $in: ['queued', 'running', 'waiting_quota'] } }).lean()) ||
    (await Job.findOne({ key }).sort({ createdAt: -1 }).lean())
  );
}

/** Make a failed or quota-parked job run again now (user pressed "try again") */
export async function retryJob(id) {
  return Job.findOneAndUpdate(
    { _id: id, status: { $in: ['failed', 'waiting_quota'] } },
    { $set: { status: 'queued', runAt: new Date(), attempts: 0, lastError: null }, $unset: { finishedAt: 1 } },
    { returnDocument: 'after' }
  ).then((j) => {
    wake?.();
    return j;
  });
}

/** Atomically claim one due job of the given types (or an expired lease). */
export async function claimJob(types, now = new Date()) {
  return Job.findOneAndUpdate(
    {
      type: { $in: types },
      $or: [
        { status: { $in: ['queued', 'waiting_quota'] }, runAt: { $lte: now } },
        { status: 'running', lockedUntil: { $lt: now } }, // its worker died (restart, sleep)
      ],
    },
    { $set: { status: 'running', lockedUntil: new Date(now.getTime() + QUEUE.leaseMs), startedAt: now }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, returnDocument: 'after' }
  );
}

/** Run one claimed job to its next state. Exported for tests. */
export async function runJob(job) {
  const handler = handlers.get(job.type);
  const renew = setInterval(() => {
    Job.updateOne({ _id: job._id, status: 'running' }, { $set: { lockedUntil: new Date(Date.now() + QUEUE.leaseMs) } }).catch(() => {});
  }, QUEUE.leaseMs / 3);
  renew.unref?.();
  try {
    if (!handler) throw Object.assign(new Error(`No handler for job type ${job.type}`), { fatal: true });
    const result = await handler(job.payload || {}, job);
    await Job.updateOne(
      { _id: job._id },
      { $set: { status: 'done', result: result ?? null, finishedAt: new Date(), lastError: null, payload: {} }, $unset: { lockedUntil: 1 } }
    );
    return 'done';
  } catch (e) {
    const quota = e instanceof QuotaWait || e.status === 429;
    if (quota) {
      const runAt = e.runAt || new Date(Date.now() + msUntilReset() + 60_000);
      await Job.updateOne(
        { _id: job._id },
        { $set: { status: 'waiting_quota', runAt, lastError: e.message }, $inc: { attempts: -1 }, $unset: { lockedUntil: 1 } }
      );
      return 'waiting_quota';
    }
    const last = e.fatal || e.status === 400 || e.status === 404 || e.status === 409 || job.attempts >= job.maxAttempts;
    if (last) {
      console.warn(`[jobs] ${job.type} ${job._id} failed: ${e.message}`);
      await Job.updateOne(
        { _id: job._id },
        // payload kept so "try again" can re-run it; the finishedAt TTL index deletes the job after 7 days
        { $set: { status: 'failed', finishedAt: new Date(), lastError: String(e.message).slice(0, 500) }, $unset: { lockedUntil: 1 } }
      );
      return 'failed';
    }
    const wait = QUEUE.backoffMs[Math.min(job.attempts - 1, QUEUE.backoffMs.length - 1)];
    console.warn(`[jobs] ${job.type} ${job._id} attempt ${job.attempts} failed (${e.message}); retry in ${wait / 1000} s`);
    await Job.updateOne(
      { _id: job._id },
      { $set: { status: 'queued', runAt: new Date(Date.now() + wait), lastError: String(e.message).slice(0, 500) }, $unset: { lockedUntil: 1 } }
    );
    return 'retry';
  } finally {
    clearInterval(renew);
  }
}

// ---------------- worker ----------------
const running = new Map(); // type -> number of jobs of that type running in this process
let stopped = true;

const limitOf = (type) => QUEUE.concurrency[type] ?? QUEUE.concurrency.default;

/** Claim and start as many jobs as the per-type limits allow. Returns how many were started. */
export async function tick() {
  let started = 0;
  for (;;) {
    const free = [...handlers.keys()].filter((t) => (running.get(t) || 0) < limitOf(t));
    if (!free.length) break;
    const job = await claimJob(free);
    if (!job) break;
    running.set(job.type, (running.get(job.type) || 0) + 1);
    started++;
    runJob(job)
      .catch((e) => console.error('[jobs] worker error', e.message))
      .finally(() => {
        running.set(job.type, running.get(job.type) - 1);
        wake?.(); // a slot is free
      });
  }
  return started;
}

/** Start the polling worker (index.js, after the database connected). */
export function startWorker() {
  if (!stopped) return;
  stopped = false;
  (async () => {
    while (!stopped) {
      try {
        await tick();
      } catch (e) {
        console.error('[jobs] poll failed', e.message);
      }
      await new Promise((resolve) => {
        const t = setTimeout(resolve, QUEUE.pollMs);
        t.unref?.();
        wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
      wake = null;
    }
  })();
}

export function stopWorker() {
  stopped = true;
  wake?.();
}

/** Wait until no job of this process is running and none is due (tests) */
export async function drain({ timeoutMs = 30_000 } = {}) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    await tick();
    const busy = [...running.values()].some((n) => n > 0);
    const due = await Job.exists({ status: 'queued', runAt: { $lte: new Date() } });
    if (!busy && !due) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('drain: jobs still running');
}

/** What the client sees of a job */
export function jobView(job) {
  if (!job) return null;
  return {
    _id: job._id,
    type: job.type,
    status: job.status,
    attempts: job.attempts,
    error: job.status === 'failed' || job.status === 'waiting_quota' || job.status === 'queued' ? job.lastError || null : null,
    runAt: job.runAt,
    result: job.status === 'done' ? job.result : null,
  };
}

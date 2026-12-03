// Small fetch wrapper: sends/parses JSON and throws readable errors.
// Phase 6: the login lives in an httpOnly cookie set by the server (JavaScript never sees the token). The API is
// on the same origin (Vite proxy locally, Vercel rewrite live), so the browser sends the cookie by itself.
// Every request carries X-Requested-With: fetch, which the server requires for changes (CSRF protection).

// "Waking up the server" (free host sleeps when idle): listeners get true while the API is unreachable
const wakeListeners = new Set();
export const onServerWaking = (fn) => {
  wakeListeners.add(fn);
  return () => wakeListeners.delete(fn);
};
const setWaking = (v) => wakeListeners.forEach((fn) => fn(v));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Responses the proxy gives while the server is asleep or starting (Vercel rewrite -> Render)
const WAKING_STATUS = new Set([502, 503, 504]);

export async function api(path, { method = 'GET', body, wakeRetries = 6 } = {}) {
  // FormData (file uploads): let the browser set the multipart Content-Type itself
  const isForm = body instanceof FormData;
  const headers = { 'X-Requested-With': 'fetch', ...(isForm ? {} : { 'Content-Type': 'application/json' }) };

  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        body: isForm ? body : body ? JSON.stringify(body) : undefined,
      });
    } catch {
      res = null; // network error
    }
    // a sleeping / waking server: wait and try again (only for reads, or for any request that never got an answer)
    const waking = !res || (WAKING_STATUS.has(res.status) && !(await res.clone().json().catch(() => null))?.message);
    if (waking && attempt < wakeRetries && (method === 'GET' || !res)) {
      setWaking(true);
      await sleep(5000);
      continue;
    }
    break;
  }
  setWaking(false);
  if (!res) throw new Error('Cannot reach the server. Please check your connection and try again.');

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data; // extra fields, e.g. sessionId of an interview already in progress
    throw err;
  }
  return data;
}

/**
 * Phase 6: wait for a background job (analysis, fixed-interview questions) by polling GET /api/jobs/:id.
 * Calls onUpdate(job) on every poll. Resolves with the job's result; rejects with its error if it failed or
 * is waiting for the daily AI quota (err.job has the details, err.waiting = true for quota).
 */
export async function waitForJob(job, { onUpdate, timeoutMs = 10 * 60_000 } = {}) {
  const end = Date.now() + timeoutMs;
  let delay = 1500;
  for (;;) {
    onUpdate?.(job);
    if (job.status === 'done') return job.result;
    if (job.status === 'failed' || job.status === 'waiting_quota') {
      const err = new Error(job.error || (job.status === 'failed' ? 'The job failed.' : 'Waiting for the daily AI limit to reset.'));
      err.job = job;
      err.waiting = job.status === 'waiting_quota';
      throw err;
    }
    if (Date.now() > end) throw new Error('This is taking unusually long. It continues on the server: check the dashboard in a few minutes.');
    await sleep(delay);
    delay = Math.min(5000, delay * 1.3);
    job = (await api(`/jobs/${job._id}`)).job;
  }
}

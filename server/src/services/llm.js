// The ONLY file that talks to the AI provider (Gemini). Everything else calls
// generateJSON() / embed() / modelInfo(), so switching provider means changing just this file.
//
// Every call names a TASK (extraction, questions, judge, score_a, …). config/models.js maps each
// task to a list of models: the first is used, the others are fallbacks on 429/503. Calls are
// paced per model (requests/minute, calls in flight), counted per day in MongoDB, and can be
// recorded/replayed (llmRecorder.js) so tests don't spend the free-tier quota.
import { GoogleGenAI } from '@google/genai';
import { modelsForTask, lastResortForTask, EMBED_MODEL, limitsFor } from '../config/models.js';
import { acquireSlot, countRequest, markExhausted, remainingToday, resetInWords } from './aiQuota.js';
import { llmMode, fixtureKey, replay, record } from './llmRecorder.js';

let client;
function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error('GEMINI_API_KEY is not set in server/.env');
    err.status = 500;
    throw err;
  }
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

/** Models in use (read lazily so scripts that load dotenv later still get the right values) */
export function modelInfo(task = 'extraction') {
  return {
    genModel: modelsForTask(task)[0],
    embedModel: EMBED_MODEL,
    embedDims: Number(process.env.GEMINI_EMBED_DIMS || 768),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Classify a Gemini error. Google's 429 body says WHICH quota was hit:
 * a "...PerDay..." quota id = daily limit (no point retrying today), otherwise per-minute.
 */
export function classifyError(e) {
  const status = e.status ?? e.code;
  let body = null;
  try {
    const msg = String(e.message || '');
    body = JSON.parse(msg.slice(msg.indexOf('{')));
  } catch {
    /* not JSON */
  }
  const details = body?.error?.details || [];
  const quotaIds = details.flatMap((d) => (d['@type']?.includes('QuotaFailure') ? (d.violations || []).map((v) => v.quotaId || '') : []));
  const retry = details.find((d) => d['@type']?.includes('RetryInfo'))?.retryDelay; // e.g. "37s"
  return {
    status,
    daily: status === 429 && quotaIds.some((q) => /PerDay/i.test(q)),
    perMinute: status === 429 && !quotaIds.some((q) => /PerDay/i.test(q)),
    overloaded: status === 503 || status === 500,
    retryAfterMs: retry ? parseFloat(retry) * 1000 : null,
  };
}

// waits before retry 2 and 3 on an overload (tests shorten them)
export const RETRY = { delays: [2000, 6000] };

const deadlineError = () => Object.assign(new Error('time-box reached'), { kind: 'deadline', status: 504 });

/**
 * One model, with retries for short-lived problems. Throws a classified error otherwise.
 * @param deadline optional absolute time (ms): never wait or retry past it (Phase 4 time-box)
 */
export async function callModel(model, request, { deadline } = {}) {
  const remaining = await remainingToday(model);
  if (remaining <= 0) throw Object.assign(new Error(`${model}: daily limit used up`), { kind: 'daily' });

  const { delays } = RETRY;
  const overloadRetries = Math.min(limitsFor(model).overloadRetries ?? delays.length, delays.length);
  for (let attempt = 0; ; attempt++) {
    if (deadline && Date.now() >= deadline) throw deadlineError();
    const release = await acquireSlot(model);
    // cancel a request that hangs (the SDK has no default timeout), or that runs past the time-box
    const ctrl = new AbortController();
    const cutAt = deadline ? Math.min(limitsFor(model).timeoutMs, deadline - Date.now()) : limitsFor(model).timeoutMs;
    const timer = setTimeout(() => ctrl.abort(), Math.max(1, cutAt));
    // Hard stop 1 s later even if the SDK ignores the abort signal: observed once (Phase 4 testing), a
    // request on a lite model stayed pending for 930 s after its abort and stalled an interview answer
    let hardTimer;
    const hardStop = new Promise((_, reject) => {
      hardTimer = setTimeout(() => {
        ctrl.abort();
        reject(new Error('no response (hard timeout)'));
      }, Math.max(1, cutAt) + 1000);
    });
    try {
      const pending = request(model, ctrl.signal);
      pending.catch(() => {}); // if the hard stop wins, a late rejection must not crash the process
      const res = await Promise.race([pending, hardStop]);
      await countRequest(model);
      return res;
    } catch (e) {
      const timedOut = ctrl.signal.aborted;
      if (timedOut && deadline && Date.now() >= deadline - 5) {
        await countRequest(model); // the request was sent, so it counts
        throw deadlineError();
      }
      const c = timedOut ? { status: 504, overloaded: true } : classifyError(e);
      if (timedOut || c.status === 429 || c.overloaded) {
        console.log(`[ai] ${model}: ${timedOut ? `no response after ${limitsFor(model).timeoutMs / 1000} s` : c.daily ? 'daily limit' : c.perMinute ? 'per-minute limit' : `HTTP ${c.status}`} (attempt ${attempt + 1})`);
      }
      if (c.status !== 429) await countRequest(model); // non-429 failures still count as a request
      if (c.daily) {
        await markExhausted(model);
        throw Object.assign(new Error(`${model}: daily limit reached (Google)`), { kind: 'daily' });
      }
      // per-minute limit: wait as long as Google asks (max 60 s); overload: short backoff
      if ((c.perMinute && attempt < delays.length) || (c.overloaded && attempt < overloadRetries)) {
        const wait = c.perMinute ? Math.min(c.retryAfterMs ?? 20000, 60000) : delays[attempt];
        if (deadline && Date.now() + wait >= deadline) throw deadlineError(); // no time left for a retry
        await sleep(wait);
        continue;
      }
      if (c.perMinute || c.overloaded)
        throw Object.assign(new Error(`${model}: ${c.perMinute ? 'rate limited' : 'overloaded'}`), { kind: 'busy', overloaded: !c.perMinute });
      throw Object.assign(new Error(`AI service error (${model}): ${e.message}`), { kind: 'fatal', status: 502 });
    } finally {
      clearTimeout(timer);
      clearTimeout(hardTimer);
      release();
    }
  }
}

/**
 * Try each model of the task in order; return { res, model, fallbackFrom, lastResort }.
 * If every model of the task is unavailable (overloaded = 503/500/no response, or out of daily quota) and at
 * least one was OVERLOADED, the task's last-resort models are tried too (2026-12-04: lite for extraction +
 * questions, so a flash outage doesn't give real users an error). Not on per-minute limits (a short wait
 * fixes those) and not when every model is only out of daily quota (the job queue waits for the reset).
 * `lastResort: true` marks such answers.
 */
export async function withFallback(task, request, deadline) {
  const models = modelsForTask(task);
  const problems = [];
  let anyOverloaded = false;
  let allUnavailable = true; // overloaded or daily limit
  const tryModel = async (model, lastResort) => {
    const res = await callModel(model, request, { deadline });
    if (model !== models[0]) console.log(`[ai] ${task}: answered by ${lastResort ? 'LAST-RESORT' : 'fallback'} ${model} (${problems.join('; ')})`);
    return { res, model, fallbackFrom: model !== models[0] ? models[0] : undefined, lastResort };
  };
  for (const model of models) {
    try {
      return await tryModel(model, false);
    } catch (e) {
      if (e.kind === 'fatal' || e.kind === 'deadline') throw e;
      if (e.overloaded) anyOverloaded = true;
      else if (e.kind !== 'daily') allUnavailable = false;
      problems.push(e.message);
    }
  }
  if (anyOverloaded && allUnavailable) {
    for (const model of lastResortForTask(task)) {
      try {
        return await tryModel(model, true);
      } catch (e) {
        if (e.kind === 'fatal' || e.kind === 'deadline') throw e;
        problems.push(e.message);
      }
    }
  }
  const allDaily = problems.every((p) => /daily/.test(p));
  const err = new Error(
    allDaily
      ? `Today's free AI limit for this step is used up. It resets in ${resetInWords()}.`
      : 'The AI service is busy right now (rate limit or overload). Please try again in a minute.'
  );
  err.status = allDaily ? 429 : 503;
  err.detail = problems;
  throw err;
}

/**
 * Ask the model for JSON that follows `schema` (Gemini structured output).
 * temperature 0 = least random, but NOT fully deterministic — callers cache results.
 * @param deadlineMs optional time-box for the WHOLE call incl. retries and fallbacks (throws kind 'deadline')
 * @returns {{ data, meta: { task, model, modelVersion, fallbackFrom?, replayed? } }}
 */
export async function generateJSON({ task, prompt, schema, temperature = 0, deadlineMs }) {
  if (!task) throw new Error('generateJSON needs a task (see config/models.js)');
  const mode = llmMode();
  const key = fixtureKey('generate', { task, prompt, schema, temperature });
  if (mode === 'replay') {
    const r = replay(key, `${task} call`);
    return { data: r.data, meta: { ...r.meta, replayed: true } };
  }

  const deadline = deadlineMs ? Date.now() + deadlineMs : undefined;
  const { res, model, fallbackFrom, lastResort } = await withFallback(task, (m, signal) =>
    getClient().models.generateContent({
      model: m,
      contents: prompt,
      config: { temperature, responseMimeType: 'application/json', responseSchema: schema, abortSignal: signal },
    }),
    deadline
  );
  let data;
  try {
    data = JSON.parse(res.text);
  } catch {
    throw Object.assign(new Error('AI returned invalid JSON'), { status: 502 });
  }
  // modelVersion = the model that ACTUALLY answered (Google may serve a newer one behind a name)
  const meta = { task, model, modelVersion: res.modelVersion || model, ...(fallbackFrom && { fallbackFrom }), ...(lastResort && { lastResort: true }) };
  if (mode === 'record') record(key, { kind: 'generate', task, promptStart: prompt.slice(0, 300) }, { data, meta });
  return { data, meta };
}

async function embedRequest(contents) {
  const { embedModel, embedDims } = modelInfo();
  return callModel(embedModel, (m, signal) =>
    getClient().models.embedContent({ model: m, contents, config: { taskType: 'SEMANTIC_SIMILARITY', outputDimensionality: embedDims, abortSignal: signal } })
  ).catch((e) => {
    throw Object.assign(new Error(e.kind === 'daily' ? `Today's free embedding limit is used up. It resets in ${resetInWords()}.` : e.message), {
      status: e.kind === 'daily' ? 429 : e.status || 503,
    });
  });
}

/** Embed many short texts. Returns one vector (array of numbers) per text, same order. */
export async function embed(texts) {
  const mode = llmMode();
  const { embedModel, embedDims } = modelInfo();
  const key = fixtureKey('embed', { embedModel, embedDims, texts });
  if (mode === 'replay') return replay(key, `embedding of ${texts.length} text(s)`).vectors;

  const out = [];
  // gemini-embedding-001 takes up to 100 texts per request and returns one vector each.
  // gemini-embedding-2 (multimodal) merges a list into ONE vector, so it needs one request
  // per text — detected by the count not matching.
  for (let i = 0; i < texts.length; i += 100) {
    const batch = texts.slice(i, i + 100);
    const res = await embedRequest(batch);
    if (res.embeddings.length === batch.length) {
      out.push(...res.embeddings.map((e) => e.values));
      continue;
    }
    for (const t of batch) out.push((await embedRequest(t)).embeddings[0].values);
  }
  // rounded in fixtures to keep files small (cosine is unaffected at 5 decimals)
  if (mode === 'record') record(key, { kind: 'embed', count: texts.length }, { vectors: out.map((v) => v.map((x) => Math.round(x * 1e5) / 1e5)) });
  return out;
}

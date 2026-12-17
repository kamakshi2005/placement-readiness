// Which AI model does which job, and each model's free-tier limits.
// Limits are from aistudio.google.com/rate-limit for this key (checked Nov 2026). Google can change
// them at any time — if you see unexpected 429s, check that page and update the numbers here.

// Each task has a list of models: the first is used normally, the rest are fallbacks tried on
// 429 (rate/daily limit) or 503 (overloaded). Override the first one per task with an env var,
// e.g. GEMINI_MODEL_SCORE_A=gemini-3.1-flash-lite.
export const TASK_MODELS = {
  // few, high-value calls -> the strongest (but 20/day) model, with the other flash as fallback
  extraction: ['gemini-3.5-flash', 'gemini-3.8-flash'], // resume / JD skill extraction
  questions: ['gemini-3.5-flash', 'gemini-3.8-flash'], // writing interview questions (+ repair)
  // many small calls -> lite models (500/day each)
  judge: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'], // matcher's borderline yes/partial/no
  // scoring runs deliberately use DIFFERENT models, so disagreement also reflects different
  // model biases, not only sampling noise (fallback = the other lite model)
  score_a: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  score_b: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  score_c: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  eval: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'], // validation-script helpers (test answers)
  // Phase 3: one-time quality check of new item-bank questions (writing them uses `questions`)
  item_check: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  // Phase 4: probing follow-ups mid-interview, and hints for older bank items (checked by item_check,
  // i.e. a DIFFERENT model than the one that wrote them)
  probe: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  hint: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  // Phase 8 (teach-first): lessons are written once per skill by flash (capped per day, TEACH.flashLessonsPerDay;
  // past the cap `lesson_lite` writes it, flagged as backup model), checked by a lite model, and every bank item
  // of the skill is judged lesson-covered or not (for the Phase 10 outcome questions)
  lesson: ['gemini-3.5-flash', 'gemini-3.8-flash'],
  lesson_lite: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  lesson_check: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  lesson_coverage: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  skill_category: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'], // study only: unlisted skills -> one category
};

// Last resort (2026-12-04): used ONLY when every model of the task above is unavailable (overloaded =
// 503 / no response, or out of daily quota) and at least one was overloaded. Not used for per-minute
// limits, nor when all are only out of daily quota (jobs wait for the reset). The answer is marked
// `lastResort: true` in its meta (stored with the analysis / questions) and is not cached, so the
// same input goes to flash again next time. Extraction quality on lite: eval:extraction.
export const TASK_LAST_RESORT = {
  extraction: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  questions: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  lesson: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
};

export function lastResortForTask(task) {
  if (process.env.AI_LAST_RESORT === 'off') return [];
  return TASK_LAST_RESORT[task] || [];
}

export const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001';

// rpm = requests per minute, rpd = requests per day, concurrency = calls in flight at once,
// timeoutMs = give up on ONE request after this long (a hung request once stalled scoring for
// 5 minutes); a timeout is treated like an overload: retry, then fall back to the next model.
// overloadRetries = how often ONE model is retried after a 503 / no response before moving on (default 2).
// Flash: 0 (2026-12-08): Google counts failed requests against the 20/day limit, so after one overload the
// task moves straight to the backup flash, then lite (TASK_LAST_RESORT). Per-minute 429s are still retried.
// Note: Google serves "gemini-3.5-flash" with Gemini 3.6 Flash; its quota is listed under 3.6.
export const MODEL_LIMITS = {
  'gemini-3.5-flash': { rpm: 5, rpd: 20, concurrency: 1, timeoutMs: 120000, overloadRetries: 0 }, // writing 8 questions can take ~45 s
  'gemini-3.8-flash': { rpm: 5, rpd: 20, concurrency: 1, timeoutMs: 120000, overloadRetries: 0 },
  'gemini-3.5-flash-lite': { rpm: 15, rpd: 500, concurrency: 3, timeoutMs: 45000 }, // usually 2–4 s
  'gemini-3.1-flash-lite': { rpm: 15, rpd: 500, concurrency: 3, timeoutMs: 45000 },
  'gemini-embedding-001': { rpm: 100, rpd: 1000, concurrency: 5, timeoutMs: 30000 },
  'gemini-embedding-2': { rpm: 100, rpd: 1000, concurrency: 5, timeoutMs: 30000 },
};
const DEFAULT_LIMITS = { rpm: 5, rpd: 20, concurrency: 1, timeoutMs: 120000 }; // unknown model: be careful

export function limitsFor(model) {
  return MODEL_LIMITS[model] || DEFAULT_LIMITS;
}

/** Model list for a task, with an optional env override for the first choice */
export function modelsForTask(task) {
  const list = TASK_MODELS[task];
  if (!list) throw new Error(`Unknown AI task "${task}"`);
  const override = process.env[`GEMINI_MODEL_${task.toUpperCase()}`];
  return override ? [override, ...list.filter((m) => m !== override)] : list;
}

// Free-tier daily quotas reset at midnight Pacific time
export const QUOTA_TIMEZONE = 'America/Los_Angeles';

// Keep this many requests per model in reserve: a job only starts if it fits under rpd - reserve
export const DAILY_RESERVE = 2;

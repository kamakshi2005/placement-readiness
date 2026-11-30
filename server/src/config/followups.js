// Phase 4 — follow-up questions: probing follow-ups (fixed + assessment) and hint + second attempt
// scaffolding (practice). Provisional values; see the Decision log in CLAUDE.md.

// Probing follow-up: one short question about what the student actually wrote
export const FOLLOWUP = {
  promptVersion: 'f2', // f2: only ASK (no embedded statements), pitched at the original difficulty
  perSession: 3, // at most 3 follow-ups per session, at most 1 per main question
  minWords: 25, // shorter answers are not probed (a thin answer is already clear evidence)
  maxWords: 45, // the prompt asks for ≤ 35 words; longer ones are dropped by the code check
  deadlineMs: 15000, // time-box for writing it: slower or failed -> no follow-up, the interview continues
  timeLimitSec: 90,
  purposes: ['clarify', 'deepen', 'challenge', 'missing'],
};

/**
 * FOLLOWUP_AFFECTS_MASTERY (env, default false): follow-up answers are scored and shown, but do not
 * update mastery until ~10 real follow-ups and their live-written key points have been reviewed.
 * Read lazily so scripts/tests that set the variable after import still work.
 */
export const followUpAffectsMastery = () => String(process.env.FOLLOWUP_AFFECTS_MASTERY || '').toLowerCase() === 'true';

// Practice scaffolding: one hint and one second attempt
export const RETRY = {
  belowP: 0.5, // offered only if the skill was < 50 % likely mastered before the answer
  belowScore: 60, // ... and the first attempt scored < 60
  timeLimitSec: 120,
  deadlineMs: 15000, // time-box for back-filling the hints of an older bank item
};

// How a hint changes the reading of the answer (difficulty-aware BKT): the hint raises
// guess = P(score ≥ 60 | not mastered) to guess + share·(1 − guess), capped at maxGuess.
// The cap 0.40 is where the not-mastered curve becomes flat (Beta(1, 1)); above it the curve would
// RISE towards 100 and a higher score could become weaker evidence (breaks the Phase 2 guarantee).
export const HINT = {
  guessShare: 0.25,
  maxGuess: 0.4,
  writePromptVersion: 'h2', // back-filling hints for existing bank items (h2: concepts/steps, no metaphors)
};

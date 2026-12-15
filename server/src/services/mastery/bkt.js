// Bayesian Knowledge Tracing for one skill — pure functions (no AI, no database).
//
// State: P(mastered). For every answer (evidence):
//   1. Bayes update, tempered by the evidence weight w (0..1):
//        P' = P·L_m^w / (P·L_m^w + (1 − P)·L_n^w)
//      L_m / L_n = how likely this score is if the skill IS / IS NOT mastered.
//      w = 1 is the normal update, w = 0 changes nothing.
//   2. Between interviews whose results the student viewed: learning,
//        P' = P + (1 − P)·learn       (no learning between questions of ONE interview: no feedback)
//
// Two evidence models:
//   continuous (main)  — L from the Beta score curves (the exact score counts)
//   threshold (baseline) — score ≥ 60 is "correct": L = 1 − slip / guess, else slip / 1 − guess
// ASSUMPTION: answers within one interview are independent evidence given the mastery state.
import { fitCurve, curveDensity } from '../../utils/beta.js';
import { PARAMS, CURVES, RANGE } from '../../config/mastery.js';
import { LEVEL_PARAMS } from '../../config/adaptive.js';
import { HINT } from '../../config/followups.js';

const curveCache = new Map();

/** Mastered / not-mastered score curves that match the given guess and slip */
export function curvesFor({ guess, slip }, curves = CURVES) {
  const key = `${guess}|${slip}|${curves.eps}|${curves.cut}`;
  if (!curveCache.has(key)) {
    curveCache.set(key, {
      mastered: fitCurve({ cut: curves.cut, tail: 'below', target: slip, eps: curves.eps }),
      notMastered: fitCurve({ cut: curves.cut, tail: 'above', target: guess, eps: curves.eps }),
    });
  }
  return curveCache.get(key);
}

/** Likelihoods [L_mastered, L_notMastered] of a 0–100 score under each evidence model */
export function likelihoods(score, params, model = 'continuous', curves = CURVES) {
  const s = Math.min(curves.clamp[1], Math.max(curves.clamp[0], score / 100));
  if (model === 'threshold') {
    const correct = score >= curves.cut * 100;
    return correct ? [1 - params.slip, params.guess] : [params.slip, 1 - params.guess];
  }
  const c = curvesFor(params, curves);
  return [curveDensity(s, c.mastered), curveDensity(s, c.notMastered)];
}

/**
 * One tempered Bayes update: posterior odds = prior odds × (lm/ln)^w, with the factor capped at
 * × cap and ÷ cap (Phase 7, config/reliability.js). cap = Infinity (default) = no cap, as before Phase 7.
 */
export function bayesUpdate(p, [lm, ln], w, cap = Infinity) {
  if (cap === Infinity) {
    const a = p * lm ** w;
    const b = (1 - p) * ln ** w;
    return a / (a + b);
  }
  if (p <= 0 || p >= 1) return p;
  const factor = Math.min(cap, Math.max(1 / cap, (lm / ln) ** w));
  const odds = (p / (1 - p)) * factor;
  return odds / (1 + odds);
}

export const learnStep = (p, learn) => p + (1 - p) * learn;

/**
 * Trace one skill through its evidence, in time order.
 * @param prior     starting P(mastered)
 * @param evidence  [{ score: 0–100, weight: 0–1, session, learnBefore }]
 *                  learnBefore = this is the first answer of a new interview AND the student
 *                  viewed the results of an earlier interview -> apply learning first
 * @returns { p, steps: [{ pBefore, pAfter, ... }] }
 */
export function traceSkill(prior, evidence, { params = PARAMS, model = 'continuous', curves = CURVES, cap = Infinity } = {}) {
  let p = prior;
  const steps = [];
  for (const ev of evidence) {
    // learnBefore: true = the between-interview rate; a number = that rate (practice: per question)
    if (ev.learnBefore) p = learnStep(p, typeof ev.learnBefore === 'number' ? ev.learnBefore : params.learn);
    const pBefore = p;
    if (ev.weight > 0) {
      const lp = levelParams(ev.level, params, curves);
      // per-answer cap: the evidence's own (domain) cap if it has one, else the trace's
      p = bayesUpdate(p, likelihoods(ev.score, ev.hinted ? hintedParams(lp) : lp, model, curves), ev.weight, ev.cap ?? cap);
    }
    steps.push({ ...ev, pBefore, pAfter: p });
  }
  return { p, steps };
}

/**
 * Phase 3 (difficulty-aware BKT, KT-IDEM style): guess/slip for a question of this difficulty level.
 * The level values are defined relative to the base PARAMS; when `params` differs from PARAMS
 * (a draw for the uncertainty range), every level shifts by the same factor. Values are kept above
 * the uniform-part floors (slip ≥ eps·cut, guess ≥ eps·(1 − cut)) and rounded so curves are reused.
 * No level (old answers without a difficulty) -> the base params, as in Phase 2.
 */
export function levelParams(level, params = PARAMS, curves = CURVES) {
  const lv = level && LEVEL_PARAMS[level];
  if (!lv) return params;
  const r2 = (x) => Math.round(x * 100) / 100;
  const guess = Math.min(0.5, Math.max(curves.eps * (1 - curves.cut) + 0.01, lv.guess * (params.guess / PARAMS.guess)));
  const slip = Math.min(0.45, Math.max(curves.eps * curves.cut + 0.01, lv.slip * (params.slip / PARAMS.slip)));
  return { ...params, guess: r2(guess), slip: r2(slip) };
}

/**
 * Phase 4: an answer given after a hint (practice retry, or a follow-up that names the missing area).
 * The hint makes a good score more likely even WITHOUT mastery, so guess rises:
 *   guess_hint = guess + HINT.guessShare·(1 − guess), capped at HINT.maxGuess (0.40)
 * Cap: at guess 0.40 the not-mastered curve is flat (Beta(1, 1)); a higher guess would need a curve that
 * rises towards 100, and then a higher score could count as WEAKER evidence. A guess that is already
 * above the cap (range draws for easy questions) is kept, never lowered. Slip is unchanged.
 * Result: easy 0.35 → 0.40, medium 0.20 → 0.40, hard 0.08 → 0.31.
 */
export function hintedParams(params) {
  const raised = Math.min(HINT.maxGuess, params.guess + HINT.guessShare * (1 - params.guess));
  return { ...params, guess: Math.round(Math.max(params.guess, raised) * 100) / 100 };
}

// ---------------- uncertainty range (parameter uncertainty) ----------------

/** Small seeded random generator (mulberry32) so a skill's range is stable between recomputations */
export function seededRandom(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function percentile(sorted, q) {
  const i = (sorted.length - 1) * (q / 100);
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

/**
 * Re-run the trace with many plausible parameter sets; the middle 80 % of the resulting
 * P(mastered) values is the range shown to the student. Little evidence -> the prior's
 * uncertainty dominates -> wide; much consistent evidence -> all sets agree -> narrow.
 */
export function masteryRange(prior, evidence, { seed = 'x', range = RANGE, curves = CURVES } = {}) {
  const ps = drawParamSets(seed, range, curves).map((d) => traceWithDraw(prior, evidence, d, curves));
  ps.sort((a, b) => a - b);
  return { low: percentile(ps, range.percentiles[0]), high: percentile(ps, range.percentiles[1]) };
}

/**
 * The plausible parameter sets behind a range (Phase 7: factored out so a ROUND can use the same draw for all
 * its skills: if the scorer is really lenient, it is lenient everywhere). Same random sequence as before.
 * @returns [{ params: { learn, guess, slip, forget }, priorFactor }]
 */
export function drawParamSets(seed, range = RANGE, curves = CURVES) {
  const rnd = seededRandom(seed);
  const u = ([lo, hi]) => lo + (hi - lo) * rnd();
  // the uniform part alone puts eps·cut of mastered scores below the cut: slip/guess can't be lower
  const slipRange = [Math.max(range.slip[0], curves.eps * curves.cut + 0.01), range.slip[1]];
  const guessRange = [Math.max(range.guess[0], curves.eps * (1 - curves.cut) + 0.01), range.guess[1]];
  const draws = [];
  for (let i = 0; i < range.draws; i++) {
    const params = { learn: u(range.learn), guess: u(guessRange), slip: u(slipRange), forget: 0 };
    // round guess/slip so the curve cache gets reused across draws (2 decimals is plenty)
    params.guess = Math.round(params.guess * 100) / 100;
    params.slip = Math.round(params.slip * 100) / 100;
    draws.push({ params, priorFactor: u(range.priorFactor) });
  }
  return draws;
}

/** P(mastered) of one skill under one parameter draw */
export function traceWithDraw(prior, evidence, { params, priorFactor }, curves = CURVES) {
  const pr = Math.min(0.98, Math.max(0.02, prior * priorFactor));
  return traceSkill(pr, evidence, { params, curves }).p;
}

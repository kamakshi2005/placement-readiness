// Phase 5: the simulated world (students, item bank, scores). Pre-registered in eval/sim/preregistration.json.
// The ENGINE never sees anything here except the scores and confidences it produces and the item labels.
import { curvesFor } from '../src/services/mastery/bkt.js';
import { PRIORS } from '../src/config/mastery.js';
import { LEVELS, LEVEL_PARAMS } from '../src/config/adaptive.js';
import { betaCdf, betaPdf, curveDensity } from '../src/utils/beta.js';
import { rng, gaussian, betaSample, normCdf, probit } from './random.js';

export const SKILLS = [
  { id: 's0', importance: 'required', status: 'missing' },
  { id: 's1', importance: 'required', status: 'partial' },
  { id: 's2', importance: 'required', status: 'matched' },
  { id: 's3', importance: 'nice_to_have', status: 'missing' },
  { id: 's4', importance: 'nice_to_have', status: 'partial' },
];
export const ITEMS_PER_LEVEL = 8;
const JITTER = [0.7, 1.3];
const GUESS_BOUNDS = [0.07, 0.5];
const SLIP_BOUNDS = [0.1, 0.45];
const VERY_HARD = { guess: 0.07, slip: 0.4 };
const DELTA = { easy: -1, medium: 0, hard: 1, veryhard: 2 }; // M2b item difficulty by true level

const OVERCLAIM = { missing: 0.1, partial: 0.2, matched: 0.3 };
const UNDERCLAIM = { missing: 0.3, partial: 0.6, matched: 0.85 };

/** Scenario settings: how the world differs from the engine's model */
export const SCENARIOS = {
  M0: { name: 'correct model' },
  M1a: { name: 'labels wrong at random (30 %)', labels: 'random' },
  M1b: { name: 'labels one level too easy', labels: 'harder' },
  M2a: { name: 'hump-shaped score curves', curves: 'hump' },
  M2b: { name: 'skill not binary (continuous ability)', continuous: true },
  M3a: { name: 'guess +0.15', guessPlus: 0.15 },
  M3b: { name: 'slip +0.15', slipPlus: 0.15 },
  M4a: { name: 'resumes overclaim', base: OVERCLAIM },
  M4b: { name: 'resumes underclaim', base: UNDERCLAIM },
  M6: { name: 'combined (M1a + M2a + M4a)', labels: 'random', curves: 'hump', base: OVERCLAIM },
  M7: { name: 'good / bad day (within-session correlation)', dayEffectSd: 12 },
};

export function scenario(id) {
  const sc = SCENARIOS[id];
  if (!sc) throw new Error(`Unknown scenario ${id}`);
  return { id, ...sc, base: sc.base || { missing: PRIORS.missing, partial: PRIORS.partial, matched: PRIORS.matched } };
}

const round2 = (x) => Math.round(x * 100) / 100;
const clamp = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x));
const shiftLevel = (level, by) => LEVELS[Math.min(2, Math.max(0, LEVELS.indexOf(level) + by))];

/** The true level of an item with this label (M1a: 30 % one level off; M1b: one level harder) */
function trueLevelOf(sc, label, r) {
  if (sc.labels === 'random') {
    if (r() < 0.3) {
      const dir = label === 'easy' ? 1 : label === 'hard' ? -1 : r() < 0.5 ? -1 : 1;
      return shiftLevel(label, dir);
    }
    return label;
  }
  if (sc.labels === 'harder') return label === 'hard' ? 'veryhard' : shiftLevel(label, 1);
  return label;
}

/**
 * Item bank: bank[k][label] = 8 items with a true level and true item-specific guess/slip
 * (true level's value × U(0.7, 1.3), + M3 shifts, within the engine's floors and caps).
 */
export function makeBank(sc, r) {
  return SKILLS.map((s, k) =>
    Object.fromEntries(
      LEVELS.map((label) => [
        label,
        Array.from({ length: ITEMS_PER_LEVEL }, (_, slot) => {
          const trueLevel = trueLevelOf(sc, label, r);
          const base = trueLevel === 'veryhard' ? VERY_HARD : LEVEL_PARAMS[trueLevel];
          const guess = round2(clamp(base.guess * (JITTER[0] + (JITTER[1] - JITTER[0]) * r()) + (sc.guessPlus || 0), GUESS_BOUNDS));
          const slip = round2(clamp(base.slip * (JITTER[0] + (JITTER[1] - JITTER[0]) * r()) + (sc.slipPlus || 0), SLIP_BOUNDS));
          const delta = DELTA[trueLevel] + (r() * 0.6 - 0.3);
          return { id: `${s.id}-${label}-${slot}`, skill: k, label, slot, trueLevel, guess, slip, delta };
        }),
      ])
    )
  );
}

// ---------- score curves ----------
const humpCache = new Map();
/** M2a: mastered Beta(a, 2) with P(q < 0.6) = slip; not mastered Beta(2, b) with P(q ≥ 0.6) = guess (no uniform part) */
export function humpCurves(guess, slip) {
  const key = `${guess}|${slip}`;
  if (!humpCache.has(key)) {
    const bisect = (f, lo, hi) => {
      for (let i = 0; i < 100; i++) {
        const mid = Math.sqrt(lo * hi);
        if (f(mid)) lo = mid;
        else hi = mid;
      }
      return Math.sqrt(lo * hi);
    };
    const a = bisect((x) => betaCdf(0.6, x, 2) > slip, 1, 500);
    const b = bisect((x) => 1 - betaCdf(0.6, 2, x) > guess, 1, 500);
    humpCache.set(key, { a, b });
  }
  return humpCache.get(key);
}

const logistic = (x) => 1 / (1 + Math.exp(-x));
/** M2b: mean score fraction for ability θ on an item of difficulty δ */
export const continuousMean = (theta, delta) => logistic(1.7 * (theta - delta + 0.3));
const KAPPA = 10;

/** Draw q = score / 100 before scorer noise */
function sampleQ(sc, item, state, r) {
  if (sc.continuous) {
    const m = continuousMean(state.theta, item.delta);
    return betaSample(KAPPA * m, KAPPA * (1 - m), r);
  }
  if (sc.curves === 'hump') {
    const h = humpCurves(item.guess, item.slip);
    return state.mastered ? betaSample(h.a, 2, r) : betaSample(2, h.b, r);
  }
  const c = curvesFor({ guess: item.guess, slip: item.slip });
  const curve = state.mastered ? c.mastered : c.notMastered;
  if (r() < curve.eps) return r();
  return curve.b === 1 ? r() ** (1 / curve.a) : 1 - r() ** (1 / curve.b);
}

/** Density of q for (item, state), used for the numerical success probabilities */
function qDensity(sc, item, state, q) {
  if (sc.continuous) {
    const m = continuousMean(state.theta, item.delta);
    return betaPdf(q, KAPPA * m, KAPPA * (1 - m));
  }
  if (sc.curves === 'hump') {
    const h = humpCurves(item.guess, item.slip);
    return state.mastered ? betaPdf(q, h.a, 2) : betaPdf(q, 2, h.b);
  }
  const c = curvesFor({ guess: item.guess, slip: item.slip });
  return curveDensity(q, state.mastered ? c.mastered : c.notMastered);
}

// ---------- students ----------
/**
 * One student: the true state of each skill (and θ in M2b) and the session's day effect (M7).
 * Truth comes from the scenario's base rates, not from the engine's priors.
 */
export function makeStudent(sc, seed, i) {
  const r = rng(`${seed}|${i}|student`);
  const skills = SKILLS.map((s) => {
    const base = sc.base[s.status];
    if (sc.continuous) {
      const theta = probit(base) + gaussian(r);
      return { theta, mastered: theta >= 0 };
    }
    return { theta: null, mastered: r() < base };
  });
  const day = sc.dayEffectSd ? gaussian(rng(`${seed}|${i}|day`)) * sc.dayEffectSd : 0;
  return { i, skills, day };
}

/** A not-mastered skill becomes mastered (learning). M2b: θ rises to at least 0.5. */
export function learn(sc, st) {
  if (sc.continuous) st.theta = Math.max(st.theta, 0.5);
  st.mastered = true;
}

/**
 * The observed score and scoring confidence for one answer. Common random numbers: the random stream is fixed
 * by (seed, student, skill, label, slot, attempt, retry), so every policy that asks this item at this attempt
 * sees the same draw (the score still depends on the student's state at that moment, which learning changes).
 * hinted + lift: a not-mastered student answers like a mastered one with probability `lift` (M2b: θ ≥ 1).
 */
export function answer(sc, seed, student, k, item, attempt, { hinted = false, lift = 0 } = {}) {
  const r = rng(`${seed}|${student.i}|${k}|${item.label}|${item.slot}|${attempt}${hinted ? '|retry' : ''}`);
  const confidence = r() < 0.85 ? 0.85 + 0.15 * r() : 0.5 + 0.35 * r();
  const uLift = r();
  const st = student.skills[k];
  const gets = hinted && !st.mastered && uLift < lift;
  const state = sc.continuous ? { theta: gets ? Math.max(st.theta, 1) : st.theta } : { mastered: st.mastered || gets };
  const q = sampleQ(sc, item, state, r);
  const noise = gaussian(r) * (3 + 20 * (1 - confidence));
  const score = Math.round(Math.min(100, Math.max(0, 100 * q + noise + student.day)));
  return { score, confidence };
}

// ---------- true success probabilities (numerical, including scorer noise; no day effect) ----------
const Q_GRID = 400;
const CONF_POINTS = (() => {
  const pts = [];
  for (let j = 0; j < 10; j++) pts.push({ c: 0.85 + 0.15 * ((j + 0.5) / 10), w: 0.085 });
  for (let j = 0; j < 10; j++) pts.push({ c: 0.5 + 0.35 * ((j + 0.5) / 10), w: 0.015 });
  return pts;
})();
const successCache = new Map();

/** True P(observed score ≥ 60) for (item, state) — state = { mastered } or { theta } */
export function successProb(sc, item, state) {
  const key = sc.continuous
    ? `c|${item.delta.toFixed(3)}|${state.theta.toFixed(2)}`
    : `${sc.curves || 'one'}|${item.guess}|${item.slip}|${state.mastered ? 1 : 0}`;
  if (successCache.has(key)) return successCache.get(key);
  let num = 0;
  let den = 0;
  for (let g = 0; g < Q_GRID; g++) {
    const q = (g + 0.5) / Q_GRID;
    const f = qDensity(sc, item, state, q);
    if (!(f > 0) || !Number.isFinite(f)) continue;
    let pass = 0;
    for (const { c, w } of CONF_POINTS) pass += w * (1 - normCdf((59.5 - 100 * q) / (3 + 20 * (1 - c))));
    num += f * pass;
    den += f;
  }
  const p = den ? num / den : 0;
  successCache.set(key, p);
  return p;
}

/** The item's true guess (P(score ≥ 60 | not mastered)) and slip (P(score < 60 | mastered)), noise included */
export function trueRates(sc, item) {
  return { guess: successProb(sc, item, { mastered: false }), slip: 1 - successProb(sc, item, { mastered: true }) };
}

/** True chance of success for this student's current state on an item (unaided, or a hinted retry) */
export function studentSuccess(sc, item, st, { hinted = false, lift = 0 } = {}) {
  if (sc.continuous) {
    const theta = Math.round(st.theta * 20) / 20; // cache-friendly (0.05 steps)
    const plain = successProb(sc, item, { theta });
    if (!hinted || st.mastered) return plain;
    return lift * successProb(sc, item, { theta: Math.max(theta, 1) }) + (1 - lift) * plain;
  }
  const m = successProb(sc, item, { mastered: true });
  const n = successProb(sc, item, { mastered: false });
  if (st.mastered) return m;
  return hinted ? lift * m + (1 - lift) * n : n;
}

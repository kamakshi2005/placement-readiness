// Phase 7 (D2): helpers shared by the aptitude question templates.
// A template picks the ANSWER first and derives the inputs from it, so every number is clean. Wrong options are
// computed COMMON MISTAKES (each with the reason shown when a student picks it); if mistakes collide or are not
// clean, nearby clean values fill the gaps. Then the four options are shuffled with the question's seeded rng.
import { seededRandom } from '../mastery/bkt.js';

export const rngFor = (seed) => {
  const r = seededRandom(`aptitude|${seed}`);
  return {
    next: r,
    int: (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(r() * arr.length)],
  };
};

/** At most 2 decimals (all options and answers must be clean numbers) */
export const isClean = (v) => Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
export const r2 = (x) => Math.round(x * 100) / 100;

const NUM = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }); // one formatter: toLocaleString builds a new one per call (~3 ms)
const num = (v) => NUM.format(r2(v));

/** "₹1,250", "12.5 %", "7.2 days", "24 minutes" … */
export function fmt(v, unit = '') {
  if (unit === '₹') return `₹${num(v)}`;
  if (unit === '%') return `${num(v)} %`;
  if (unit === 'change%') return v === 0 ? 'no change' : `${num(Math.abs(v))} % ${v > 0 ? 'increase' : 'decrease'}`;
  if (!unit) return num(v);
  return `${num(v)} ${r2(v) === 1 && unit.endsWith('s') ? unit.slice(0, -1) : unit}`; // 1 day, 1 minute, 1 litre
}

/**
 * @param rng       from rngFor
 * @param correct   the right value
 * @param mistakes  [{ value, reason }] in order of how common they are
 * @param opts      { unit, step (gap for filler values), min (smallest allowed value, default > 0), allowZero, allowNegative }
 * @returns { values[4], options[4] (formatted), correctIndex, distractorReasons[4] (null for the right one) }
 */
export function buildOptions(rng, correct, mistakes, { unit = '', step = 1, min = 0, allowZero = false, allowNegative = false } = {}) {
  const ok = (v) => isClean(v) && (allowNegative || v > min || (allowZero && v === 0)) && fmt(v, unit) !== fmt(correct, unit);
  const chosen = [];
  for (const m of mistakes) {
    const v = r2(m.value);
    if (chosen.length < 3 && ok(v) && !chosen.some((c) => fmt(c.value, unit) === fmt(v, unit))) chosen.push({ value: v, reason: m.reason });
  }
  for (let k = 1; chosen.length < 3 && k < 200; k++) {
    for (const v of [r2(correct + k * step), r2(correct - k * step)]) {
      if (chosen.length < 3 && ok(v) && !chosen.some((c) => fmt(c.value, unit) === fmt(v, unit))) chosen.push({ value: v, reason: null });
    }
  }
  const all = [{ value: r2(correct), reason: null, right: true }, ...chosen];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return {
    values: all.map((o) => o.value),
    options: all.map((o) => fmt(o.value, unit)),
    correctIndex: all.findIndex((o) => o.right),
    distractorReasons: all.map((o) => (o.right ? null : o.reason)),
  };
}

/** Assemble a generated question (every template returns this shape) */
/** "a 60 m train" / "an 80 m train" (spoken form of the number) */
export const article = (n) => (/^(8|11|18)(\D|$)/.test(String(n)) || /^8\d*$/.test(String(n)) ? 'an' : 'a');

export function question({ stem, params, answer, unit, built, steps }) {
  return { stem, params, answer: r2(answer), unit, ...built, solutionSteps: steps };
}

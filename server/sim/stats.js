// Phase 5: paired percentile bootstrap and calibration (pure, unit-tested).
import { rng } from './random.js';

/**
 * Paired percentile bootstrap. All arrays are indexed by the same unit (student or item); one resample draws
 * unit indices with replacement and sums every array over them, so paired comparisons keep their pairing.
 * @param arrays  equal-length numeric arrays
 * @param stat    (sums, n) -> number, e.g. (s, n) => (s[0] - s[1]) / n
 * @returns { point, lo, hi } (95 % by default)
 */
export function bootstrap({ arrays, stat, resamples = 2000, level = 0.95, seed }) {
  const n = arrays[0].length;
  for (const a of arrays) if (a.length !== n) throw new Error('bootstrap: arrays differ in length');
  const total = arrays.map((a) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += a[i];
    return s;
  });
  const point = stat(total, n);
  const r = rng(seed);
  const vals = new Float64Array(resamples);
  const m = arrays.length;
  const sums = new Float64Array(m);
  for (let b = 0; b < resamples; b++) {
    sums.fill(0);
    for (let j = 0; j < n; j++) {
      const i = Math.floor(r() * n);
      for (let a = 0; a < m; a++) sums[a] += arrays[a][i];
    }
    vals[b] = stat(Array.from(sums), n);
  }
  vals.sort();
  const q = (p) => {
    const x = (resamples - 1) * p;
    const lo = Math.floor(x);
    return vals[lo] + (vals[Math.ceil(x)] - vals[lo]) * (x - lo);
  };
  const tail = (1 - level) / 2;
  return { point, lo: q(tail), hi: q(1 - tail) };
}

// common statistics on sums
export const meanStat = (s, n) => s[0] / n;
export const diffStat = (s, n) => (s[0] - s[1]) / n;
export const relReduction = (s) => 1 - s[0] / s[1];
export const ratioMinusOne = (s) => s[0] / s[1] - 1;
export const ratioStat = (s) => (s[1] ? s[0] / s[1] : 0);
export const ratioDiffStat = (s) => (s[1] ? s[0] / s[1] : 0) - (s[3] ? s[2] / s[3] : 0);

/** Expected calibration error: 10 equal-width bins of P, weighted |mean P − observed rate| */
export function ece(p, truth, bins = 10) {
  const cnt = new Float64Array(bins), sp = new Float64Array(bins), sy = new Float64Array(bins);
  for (let i = 0; i < p.length; i++) {
    const b = Math.min(bins - 1, Math.floor(p[i] * bins));
    cnt[b]++;
    sp[b] += p[i];
    sy[b] += truth[i];
  }
  let e = 0;
  for (let b = 0; b < bins; b++) if (cnt[b]) e += (cnt[b] / p.length) * Math.abs(sp[b] / cnt[b] - sy[b] / cnt[b]);
  return e;
}

export const mean = (a) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : NaN;
};

// EXPLORATORY (Phase 9, §6 of docs/plans/phase-9.md; rule and details fixed there BEFORE this ran): how much should
// one AI-scored HR answer move HR mastery? Settings reliability ∈ {0.3, 0.4, 0.5, 0.6} × odds cap ∈ {2, 3}.
// RULE: pick the MOST trusting setting (largest movement in H1) whose
//   (1) worst-world false "mastered" (H0–H5) ≤ 2.5 %, and
//   (2) range coverage of the oracle P in H1 ≥ 80 %.
// Tie-break: smaller cap, then lower reliability. Fallbacks in the plan.
// Each simulated student practises ONE HR skill: prior 0.30, up to 12 answers with feedback (learning step 0.05
// assumed by the engine before every answer after the first), stop when "mastered" (confirmation rule).
// Scores: drawn from the engine's own medium-level curves for the TRUE state, plus world noise, clamped to 0–100.
// Oracle P: exact Bayes with the world's true parameters (noise, leniency, learning), computed on a grid.
// Caveat: worlds are built from the engine's own curve family, so this chooses a setting under the model's own
// assumptions plus the measured scorer noise; it does not prove it on real students.
//   node sim/runHrReliability.js --sigma <points>        (or --eval <hr-eval results json>)
//   node sim/runHrReliability.js --quick                  development only (N 300)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { likelihoods, bayesUpdate, learnStep, levelParams, curvesFor, masteryRange, seededRandom } from '../src/services/mastery/bkt.js';
import { masteryDecision } from '../src/services/mastery/decision.js';
import { betaCdf } from '../src/utils/beta.js';
import { CURVES } from '../src/config/mastery.js';
import { HR } from '../src/config/domains.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : null);
const QUICK = args.includes('--quick');
const N = QUICK || args.includes('--sanity') ? 300 : 3000;
const MAX_ANSWERS = 12;
const CONF = 0.9; // typical scoring confidence (the engine multiplies the weight by it)
const LEARN_ENGINE = HR.learnAfterFeedback;
// --sanity: full trust (weight 1, no cap) in H0 only, where the engine's model IS the truth: coverage must be high
const SANITY = args.includes('--sanity');
const SETTINGS = SANITY ? [{ reliability: 1 / 0.9, cap: Infinity }] : [0.3, 0.4, 0.5, 0.6].flatMap((reliability) => [2, 3].map((cap) => ({ reliability, cap })));

// σ from the eval (rule in the plan): max(retest mean |d| · √π/2, mean A–B spread · √π/2 / √2)
let sigma = opt('sigma') != null ? Number(opt('sigma')) : null;
let sigmaSource = 'flag';
if (sigma == null) {
  const evalFile = opt('eval');
  if (!evalFile) throw new Error('give --sigma <points> or --eval <eval/hr/results/hr-eval-*.json>');
  const e = JSON.parse(fs.readFileSync(evalFile, 'utf8'));
  const k = Math.sqrt(Math.PI) / 2;
  sigma = Math.max(e.noise.retestMean * k, (e.noise.abSpreadMean * k) / Math.SQRT2);
  sigmaSource = `${path.basename(evalFile)}: retest ${e.noise.retestMean}, A-B ${e.noise.abSpreadMean}`;
}
sigma = Math.round(sigma * 100) / 100;

const WORLDS = {
  H0: { noise: 0, lenient: 0, learn: LEARN_ENGINE },
  H1: { noise: sigma, lenient: 0, learn: LEARN_ENGINE },
  H2: { noise: 1.5 * sigma, lenient: 0, learn: LEARN_ENGINE },
  H3: { noise: sigma, lenient: 15, learn: LEARN_ENGINE },
  H4: { noise: sigma, lenient: 0, learn: 0.1 },
  H5: { noise: sigma, lenient: 0, learn: 0 },
};

const params = levelParams(HR.level);
const curves = curvesFor(params, CURVES);
const sampleCurve = (c, rnd) => {
  if (rnd() < c.eps) return rnd();
  return c.b === 1 ? rnd() ** (1 / c.a) : 1 - rnd() ** (1 / c.b); // Beta(a,1) or Beta(1,b)
};
const normal = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/** True density of an OBSERVED integer score 0–100 given the state, in a world (grid convolution, cached) */
function oracleLikelihoods(world) {
  const G = 400;
  const cdfOf = (c, x) => (1 - c.eps) * betaCdf(x, c.a, c.b) + c.eps * x;
  const table = { m: new Float64Array(101), n: new Float64Array(101) };
  for (const [key, c, shift] of [
    ['m', curves.mastered, 0],
    ['n', curves.notMastered, world.lenient],
  ]) {
    // true (noise-free) score X in points; mass per grid cell
    const mass = [];
    for (let g = 0; g < G; g++) mass.push({ x: ((g + 0.5) / G) * 100 + shift, w: cdfOf(c, (g + 1) / G) - cdfOf(c, g / G) });
    for (let s = 0; s <= 100; s++) {
      let pr = 0;
      for (const { x, w } of mass) {
        if (world.noise === 0) {
          const v = Math.min(100, Math.max(0, x));
          pr += Math.round(v) === s ? w : 0;
          continue;
        }
        const lo = s === 0 ? -Infinity : s - 0.5;
        const hi = s === 100 ? Infinity : s + 0.5;
        pr += w * (Phi((hi - x) / world.noise) - Phi((lo - x) / world.noise));
      }
      table[key][s] = Math.max(pr, 1e-12);
    }
  }
  return table;
}

const sum = (a) => a.reduce((t, x) => t + x, 0);
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const t0 = Date.now();
const results = {};
for (const [wid, world] of Object.entries(WORLDS).filter(([w]) => !SANITY || w === 'H0' || w === 'H1')) {
  const oracle = oracleLikelihoods(world);
  for (const s of SETTINGS) {
    const key = `r${s.reliability}-cap${s.cap}`;
    const rnd = seededRandom(`phase9-hr|${wid}`); // same students for every setting (common random numbers)
    let fmNum = 0;
    let fmDen = 0;
    let covered = 0;
    let movement = 0;
    let moves = 0;
    let answersToMastered = [];
    let declared = 0;
    for (let i = 0; i < N; i++) {
      let truth = rnd() < HR.prior;
      let p = HR.prior;
      let po = HR.prior; // oracle
      const evidence = [];
      const steps = [];
      let confirmed = false;
      for (let k = 0; k < MAX_ANSWERS && !confirmed; k++) {
        if (k > 0) {
          if (!truth && rnd() < world.learn) truth = true;
          p = learnStep(p, LEARN_ENGINE);
          po = learnStep(po, world.learn);
        }
        const x = sampleCurve(truth ? curves.mastered : curves.notMastered, rnd) * 100 + (truth ? 0 : world.lenient);
        const score = Math.round(Math.min(100, Math.max(0, x + (world.noise ? world.noise * normal(rnd) : 0))));
        const w = s.reliability * CONF;
        const pBefore = p;
        p = bayesUpdate(p, likelihoods(score, params), w, s.cap);
        po = bayesUpdate(po, [oracle.m[score], oracle.n[score]], 1);
        movement += Math.abs(p - pBefore);
        moves++;
        steps.push({ weight: w, kind: 'main', pBefore, pAfter: p });
        evidence.push({ score, weight: w, level: HR.level, cap: s.cap, learnBefore: k > 0 ? LEARN_ENGINE : 0 });
        confirmed = masteryDecision(p, steps).confirmed;
        if (confirmed) answersToMastered.push(k + 1);
      }
      if (confirmed) declared++;
      if (!truth) {
        fmDen++;
        if (confirmed) fmNum++;
      }
      if (wid === 'H1' || QUICK || i < 600) {
        // range on every H1 student; on the first 600 elsewhere (reported only)
        const r = masteryRange(HR.prior, evidence, { seed: `hr-sim-${wid}-${i}` });
        if (po >= r.low - 1e-9 && po <= r.high + 1e-9) covered++;
      }
    }
    const coverageN = wid === 'H1' || QUICK ? N : Math.min(600, N);
    answersToMastered.sort((a, b) => a - b);
    (results[key] ||= { setting: s, worlds: {} }).worlds[wid] = {
      falseMastered: r4(fmNum / Math.max(1, fmDen)),
      coverage: r4(covered / coverageN),
      movementPerAnswer: r4(movement / moves),
      declaredMastered: r4(declared / N),
      medianAnswersToMastered: answersToMastered.length ? answersToMastered[Math.floor(answersToMastered.length / 2)] : null,
    };
  }
  console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${wid} done`);
}

// ---- the rule ----
const rows = Object.entries(results).map(([key, r]) => ({
  key,
  ...r.setting,
  worstFalseMastered: Math.max(...Object.values(r.worlds).map((w) => w.falseMastered)),
  coverageH1: r.worlds.H1.coverage,
  movementH1: r.worlds.H1.movementPerAnswer,
}));
for (const r of rows) {
  r.okFm = r.worstFalseMastered <= 0.025;
  r.okCov = r.coverageH1 >= 0.8;
}
const byTrust = (a, b) => b.movementH1 - a.movementH1 || a.cap - b.cap || a.reliability - b.reliability;
let chosen = rows.filter((r) => r.okFm && r.okCov).sort(byTrust)[0];
let how = 'rule';
if (!chosen) {
  chosen = rows.filter((r) => r.okFm).sort((a, b) => a.movementH1 - b.movementH1 || a.cap - b.cap || a.reliability - b.reliability)[0];
  how = chosen ? 'fallback: no setting met both; lowest-movement setting meeting false "mastered"' : null;
}
if (!chosen) {
  chosen = rows.find((r) => r.reliability === 0.3 && r.cap === 2);
  how = 'fallback: no setting met false "mastered"; reliability 0.3, cap 2 (FAILURE)';
}

console.log(`\nσ = ${sigma} points (${sigmaSource}); N = ${N} per world`);
console.log('setting        worstFM  covH1  moveH1  ok');
for (const r of rows.sort(byTrust)) console.log(`${r.key.padEnd(14)} ${(r.worstFalseMastered * 100).toFixed(2).padStart(6)}% ${(r.coverageH1 * 100).toFixed(1).padStart(5)}% ${r.movementH1.toFixed(4)}  ${r.okFm ? 'FM' : '--'} ${r.okCov ? 'COV' : '---'}`);
console.log(`\nChosen: reliability ${chosen.reliability}, cap ${chosen.cap} (${how})`);

if (!QUICK && !SANITY) {
  const out = path.join(ROOT, 'eval', 'sim', 'results', `hr-reliability-${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(out, JSON.stringify({ exploratory: true, rule: 'docs/plans/phase-9.md §6', sigma, sigmaSource, N, maxAnswers: MAX_ANSWERS, confidence: CONF, worlds: WORLDS, chosen: { reliability: chosen.reliability, maxOddsFactor: chosen.cap, how }, table: rows, results }, null, 1));
  console.log(`Saved ${path.relative(ROOT, out)}`);
}

// Phase 4 simulation: practice scaffolding (one hint + one second attempt). No AI calls, no database, seeded.
// Usage: npm run sim:scaffold  [--n 20000]
//
// Questions asked:
//  (a) Does the hint + second attempt raise practice success for weak skills (the Phase 3 limit: even an easy
//      question gives ~43–52 % predicted success)?
//  (b) Is the evidence DISCOUNT for hinted second attempts needed? Same simulated answers, three ways to update
//      mastery: discounted (this plan: weight × 0.5, hinted guess), treated as an unaided answer, ignored.
//
// Simulated truth: every student has ONE weak target skill (prior from Module 2: missing 15 % / partial 35 %),
// mastered or not (fixed: no learning, so the evidence handling is tested on its own). The engine runs practice
// as in the app: level closest to 70 % predicted success, retry offered if P < 50 % before and score < 60.
// The HINT's true effect: a non-mastered student "gets it" for the retry with probability `lift` (their retry
// score then comes from the mastered curve). With lift 0.25 the true hinted guess at medium is about the
// model's hinted guess (0.20 + 0.25·0.70 = 0.375 vs 0.40); scenarios also try a useless hint (0) and a strong one (0.6).
// CAVEAT: students come from the same model family the engine uses (see sim:adaptive); this shows sensitivity
// to the discount, not that the discount values are right. Only real data can calibrate them.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { seededRandom, curvesFor, levelParams, hintedParams, bayesUpdate, likelihoods } from '../src/services/mastery/bkt.js';
import { practiceLevel, predictedSuccess } from '../src/services/adaptive/selection.js';
import { PRIORS, WEIGHTS, MASTERED_AT } from '../src/config/mastery.js';
import { RETRY } from '../src/config/followups.js';
import { mean } from '../src/utils/stats.js';

const args = process.argv.slice(2);
const N = args.includes('--n') ? Number(args[args.indexOf('--n') + 1]) : 20000;
const QUESTIONS = 6; // main practice questions on the skill (each may get one retry)

function sampleCurve(c, rnd) {
  if (rnd() < c.eps) return rnd();
  return c.b === 1 ? rnd() ** (1 / c.a) : 1 - rnd() ** (1 / c.b);
}
function gaussian(rnd) {
  const u = Math.max(rnd(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}
/** observed score + scoring confidence, as in sim:adaptive */
function answer(level, mastered, rnd) {
  const c = curvesFor(levelParams(level));
  const confidence = rnd() < 0.85 ? 0.85 + 0.15 * rnd() : 0.5 + 0.35 * rnd();
  const q = sampleCurve(mastered ? c.mastered : c.notMastered, rnd);
  return { score: Math.round(Math.min(100, Math.max(0, 100 * q + gaussian(rnd) * (3 + 20 * (1 - confidence))))), confidence };
}

const POLICIES = {
  discounted: (p, s, level, conf) => bayesUpdate(p, likelihoods(s, hintedParams(levelParams(level))), conf * WEIGHTS.retry),
  unaided: (p, s, level, conf) => bayesUpdate(p, likelihoods(s, levelParams(level)), conf),
  ignored: (p) => p,
};

function run(lift, seed) {
  const rnd = seededRandom(seed);
  const m = Object.fromEntries(Object.keys(POLICIES).map((k) => [k, { brier: [], falseMastery: 0, nonMasters: 0, acc: [], missedMastery: 0, masters: 0 }]));
  let firstGood = 0, finalGood = 0, mains = 0, offers = 0, retryGood = 0, weakMains = 0, weakFinalGood = 0, weakFirstGood = 0;
  const predictedFirst = [];
  for (let i = 0; i < N; i++) {
    const status = i % 2 ? 'missing' : 'partial';
    const mastered = rnd() < PRIORS[status];
    // the policies see the SAME answers; question choice and retry offers follow the discounted P (= the app)
    const p = Object.fromEntries(Object.keys(POLICIES).map((k) => [k, PRIORS[status]]));
    for (let qn = 0; qn < QUESTIONS; qn++) {
      if (p.discounted >= MASTERED_AT) break;
      const before = p.discounted;
      const level = practiceLevel(before);
      predictedFirst.push(predictedSuccess(before, level));
      const a1 = answer(level, mastered, rnd);
      for (const k of Object.keys(POLICIES)) p[k] = bayesUpdate(p[k], likelihoods(a1.score, levelParams(level)), a1.confidence);
      mains++;
      const weak = before < RETRY.belowP;
      if (weak) weakMains++;
      let good = a1.score >= 60;
      if (good) firstGood++;
      if (weak && good) weakFirstGood++;
      if (weak && !good) {
        offers++;
        const gets = mastered || rnd() < lift;
        const a2 = answer(level, gets, rnd);
        if (a2.score >= 60) {
          retryGood++;
          good = true;
        }
        for (const [k, f] of Object.entries(POLICIES)) p[k] = f(p[k], a2.score, level, a2.confidence);
      }
      if (good) finalGood++;
      if (weak && good) weakFinalGood++;
    }
    for (const [k, v] of Object.entries(m)) {
      v.brier.push((p[k] - (mastered ? 1 : 0)) ** 2);
      v.acc.push((p[k] >= 0.5) === mastered ? 1 : 0);
      if (!mastered) {
        v.nonMasters++;
        if (p[k] >= MASTERED_AT) v.falseMastery++;
      } else {
        v.masters++;
        if (p[k] < MASTERED_AT) v.missedMastery++;
      }
    }
  }
  return {
    lift,
    practice: {
      mainQuestions: mains,
      predictedFirstSuccess: mean(predictedFirst),
      successWithoutScaffolding: firstGood / mains,
      successWithScaffolding: finalGood / mains,
      weakSkillQuestions: weakMains,
      weakSuccessWithout: weakFirstGood / weakMains,
      weakSuccessWith: weakFinalGood / weakMains,
      retriesOffered: offers,
      retrySuccess: retryGood / Math.max(1, offers),
    },
    mastery: Object.fromEntries(
      Object.entries(m).map(([k, v]) => [
        k,
        { brier: mean(v.brier), accuracy: mean(v.acc), falseMastery: v.falseMastery / v.nonMasters, notYetMasteredAfter6: v.missedMastery / v.masters },
      ])
    ),
  };
}

const t0 = Date.now();
const scenarios = [
  { id: 'H0', name: 'hint is useless (lift 0)', lift: 0 },
  { id: 'H1', name: 'hint helps as the model assumes (lift 0.25)', lift: 0.25 },
  { id: 'H2', name: 'hint helps a lot (lift 0.6: model under-discounts)', lift: 0.6 },
].map((s) => ({ ...s, ...run(s.lift, `scaffold-${s.id}`) }));

const pc = (x) => `${(x * 100).toFixed(1)}%`.padStart(6);
console.log(`Scaffolding simulation: ${N} students × 1 weak skill, up to ${QUESTIONS} practice questions (+ retries), no learning (${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
for (const s of scenarios) {
  const pr = s.practice;
  console.log(`${s.id}  ${s.name}`);
  console.log(
    `   practice success (score ≥ 60 on the question): without ${pc(pr.successWithoutScaffolding)} -> with hint+retry ${pc(pr.successWithScaffolding)}; weak skills (P < 50 %): ${pc(pr.weakSuccessWithout)} -> ${pc(pr.weakSuccessWith)}; ${pr.retriesOffered} retries, ${pc(pr.retrySuccess)} succeed`
  );
  console.log('   mastery after the session        Brier   accuracy   false mastery (P ≥ 95 %, not mastered)   masters not yet at 95 %');
  for (const [k, v] of Object.entries(s.mastery)) {
    console.log(`     retries ${k.padEnd(11)}          ${v.brier.toFixed(4)}   ${pc(v.accuracy)}       ${pc(v.falseMastery)}                                 ${pc(v.notYetMasteredAfter6)}`);
  }
  console.log('');
}
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'adaptive', 'results');
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `scaffold-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(out, JSON.stringify({ settings: { N, QUESTIONS, RETRY, WEIGHTS }, scenarios }, null, 2));
console.log(`Saved ${path.relative(process.cwd(), out)}`);

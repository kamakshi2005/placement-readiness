// EXPLORATORY post-hoc analysis (NOT pre-registered; decided 2026-12-03): the "decoupled" confirmation variant.
// Assessment keeps the ORIGINAL stopping rule (stop asking a skill at P >= 95 %, status "likely mastered, not yet
// confirmed"); the confirming (hard) question is asked at the start of the next practice session. Only skills the
// confirmation rule (decision.js) accepts count as "mastered". Compared, on the same students and answers as the
// pre-registered study A, with
//   original  = adaptive, "mastered" = P >= 95 % (pre-registered definition)
//   current   = adaptive with the confirmation rule inside the assessment (sim:confirm)
//   decoupled = original assessment + one confirming question per unconfirmed skill >= 95 % afterwards
// Baselines get the same post-session confirming question, so "mastered" means the same for every policy.
// No learning between the sessions (study A world). The Phase 5 verdict is not changed by this.
//   npm run sim:decoupled             -> eval/sim/results/phase5-decoupled-<date>.json
//   npm run sim:decoupled -- --quick  development only (N = 300)
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { scenario, makeBank } from './world.js';
import { runAssessment } from './policies.js';
import { bootstrap, meanStat, diffStat, ratioStat, ratioDiffStat, mean } from './stats.js';
import { rng } from './random.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const prereg = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'sim', 'preregistration.json'), 'utf8'));
const QUICK = process.argv.includes('--quick');
const N = QUICK ? 300 : prereg.studies.A.N;
const R = QUICK ? 200 : prereg.bootstrap.resamples;
const BUDGETS = prereg.studies.A.budgets;
const BASELINES = ['fixed', 'fixed-medium', 'random'];
const P3 = { maxRate: 0.05, maxAbove: 0.02 }; // the pre-registered P3 limits, applied descriptively
const t0 = Date.now();
const sum = (a) => a.reduce((s, x) => s + x, 0);
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const ci = (c) => ({ point: r5(c.point), lo: r5(c.lo), hi: r5(c.hi) });
const boot = (arrays, stat, seed) => bootstrap({ arrays, stat, resamples: R, seed });
const rate = (m, num) => sum(m[num]) / sum(m.fmDen);

const out = {
  meta: {
    exploratory: true,
    note: 'Post-hoc, NOT pre-registered. original = P >= 95 % (fmNum); current = confirmation rule inside the assessment (fmDeclNum); decoupled = original assessment + one hard confirming question afterwards (fmPostNum). Baselines judged with the post-session confirming question too.',
    date: new Date().toISOString(),
    commit: execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(),
    N,
    bootstrapResamples: R,
    quick: QUICK,
    p3Limits: P3,
  },
  scenarios: {},
};

for (const id of prereg.studies.A.scenarios) {
  const sc = scenario(id);
  const seed = `phase5-A-${id}`;
  const bank = makeBank(sc, rng(`${seed}|bank`));
  const run = (policy, confirmRule = false) => runAssessment({ sc, seed, policy, N, budgets: BUDGETS, bank, confirmRule, postConfirm: true });
  const runs = { adaptive: run('adaptive'), current: run('adaptive', true) };
  for (const b of BASELINES) runs[b] = run(b);

  const res = { variants: {}, baselines: {} };
  const A = runs.adaptive.at;
  const C = runs.current.at;
  for (const b of BUDGETS) {
    res.variants[b] = {
      original: { fm: r5(rate(A[b], 'fmNum')), accuracy: r5(mean(A[b].acc)), brier: r5(mean(A[b].brier)) },
      current: { fm: r5(rate(C[b], 'fmDeclNum')), accuracy: r5(mean(C[b].acc)), brier: r5(mean(C[b].brier)), mastered: r5(mean(C[b].declared)) },
      decoupled: { fm: r5(rate(A[b], 'fmPostNum')), accuracy: r5(mean(A[b].acc)), brier: r5(mean(A[b].brier)), mastered: r5(mean(A[b].declaredPost)), brierAfterConfirm: r5(mean(A[b].brierPost)), confirmingQuestions: r5(mean(A[b].confirmAsked)) },
    };
    res.baselines[b] = Object.fromEntries(BASELINES.map((p) => [p, { fmPost: r5(rate(runs[p].at[b], 'fmPostNum')), fmDecl: r5(rate(runs[p].at[b], 'fmDeclNum')), accuracy: r5(mean(runs[p].at[b].acc)), brier: r5(mean(runs[p].at[b].brier)) }]));
  }
  const best = (b, num) => BASELINES.reduce((x, y) => (rate(runs[y].at[b], num) < rate(runs[x].at[b], num) ? y : x));
  const brierBest = BASELINES.reduce((x, y) => (mean(runs[y].at[10].brier) < mean(runs[x].at[10].brier) ? y : x));
  res.compare = {};
  for (const b of BUDGETS) {
    const bd = best(b, 'fmPostNum');
    const bc = best(b, 'fmDeclNum');
    const dRate = ci(boot([A[b].fmPostNum, A[b].fmDen], ratioStat, `dec-r-${id}-${b}`));
    const dVs = ci(boot([A[b].fmPostNum, A[b].fmDen, runs[bd].at[b].fmPostNum, runs[bd].at[b].fmDen], ratioDiffStat, `dec-d-${id}-${b}`));
    const cRate = ci(boot([C[b].fmDeclNum, C[b].fmDen], ratioStat, `cur-r-${id}-${b}`));
    const cVs = ci(boot([C[b].fmDeclNum, C[b].fmDen, runs[bc].at[b].fmDeclNum, runs[bc].at[b].fmDen], ratioDiffStat, `cur-d-${id}-${b}`));
    res.compare[b] = {
      decoupled: { fm: dRate, comparator: bd, vsBest: dVs, withinP3: dRate.hi <= P3.maxRate && dVs.hi <= P3.maxAbove },
      current: { fm: cRate, comparator: bc, vsBest: cVs, withinP3: cRate.hi <= P3.maxRate && cVs.hi <= P3.maxAbove },
    };
  }
  res.compare.brier10 = {
    comparator: brierBest,
    decoupledVsBest: ci(boot([A[10].brier, runs[brierBest].at[10].brier], diffStat, `dec-b-${id}`)),
    currentVsBest: ci(boot([C[10].brier, runs[brierBest].at[10].brier], diffStat, `cur-b-${id}`)),
    currentVsDecoupled: ci(boot([C[10].brier, A[10].brier], diffStat, `cur-dec-b-${id}`)),
    accuracyCurrentVsDecoupled: ci(boot([C[10].acc, A[10].acc], diffStat, `cur-dec-a-${id}`)),
  };
  out.scenarios[id] = { name: sc.name, ...res };
  const pc = (x) => `${(x * 100).toFixed(2)} %`;
  const c20 = res.compare[20];
  console.log(
    `[${Math.round((Date.now() - t0) / 1000)} s] ${id}: FM@20 original ${pc(res.variants[20].original.fm)} | current ${pc(c20.current.fm.point)} [${pc(c20.current.fm.lo)}, ${pc(c20.current.fm.hi)}] vs ${c20.current.comparator} ${(c20.current.vsBest.point * 100).toFixed(2)} [${(c20.current.vsBest.hi * 100).toFixed(2)}] ${c20.current.withinP3 ? 'ok' : 'OVER'} | decoupled ${pc(c20.decoupled.fm.point)} [${pc(c20.decoupled.fm.lo)}, ${pc(c20.decoupled.fm.hi)}] vs ${c20.decoupled.comparator} ${(c20.decoupled.vsBest.point * 100).toFixed(2)} [${(c20.decoupled.vsBest.hi * 100).toFixed(2)}] ${c20.decoupled.withinP3 ? 'ok' : 'OVER'} | acc@10 ${res.variants[10].current.accuracy} vs ${res.variants[10].decoupled.accuracy} | Brier@10 ${res.variants[10].current.brier} vs ${res.variants[10].decoupled.brier}`
  );
}
const dir = path.join(ROOT, 'eval', 'sim', 'results');
const file = path.join(dir, `phase5-${QUICK ? 'quick-' : ''}decoupled-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`Saved ${path.relative(ROOT, file)}`);

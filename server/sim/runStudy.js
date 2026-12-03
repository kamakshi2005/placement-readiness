// Phase 5 simulation study runner. No AI calls, no database.
//   npm run sim:study                  full pre-registered run -> eval/sim/results/phase5-<date>.json
//   npm run sim:study -- --quick       development only (N = 300); never reported
//   npm run sim:study -- --only A,C    run some studies (development)
// Criteria, N, seeds and margins come from eval/sim/preregistration.json (frozen before this code existed).
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { scenario, makeBank } from './world.js';
import { runAssessment, runPractice, runHint } from './policies.js';
import { runShrinkage, estimateBank } from './estimators.js';
import { bootstrap, meanStat, diffStat, relReduction, ratioMinusOne, ratioStat, ratioDiffStat, ece, mean } from './stats.js';
import { rng } from './random.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREREG_PATH = path.join(ROOT, 'eval', 'sim', 'preregistration.json');
const prereg = JSON.parse(fs.readFileSync(PREREG_PATH, 'utf8'));
const args = process.argv.slice(2);
const SMOKE = args.includes('--smoke'); // CI (Phase 6): tiny run that only checks the code still works end to end
const QUICK = SMOKE || args.includes('--quick');
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : ['A', 'B', 'C', 'D'];
const S = prereg.studies;
const NA = SMOKE ? 30 : QUICK ? 300 : S.A.N;
const NB = SMOKE ? 30 : QUICK ? 300 : S.B.N;
const ND = SMOKE ? 30 : QUICK ? 300 : S.D.N;
const COHORT = SMOKE ? 60 : QUICK ? 600 : S.C.cohort;
const R = SMOKE ? 20 : QUICK ? 200 : prereg.bootstrap.resamples;
const BASELINES = ['fixed', 'fixed-medium', 'random'];
const boot = (arrays, stat, seed) => bootstrap({ arrays, stat, resamples: R, level: prereg.bootstrap.level, seed });
const t0 = Date.now();
const log = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s] ${msg}`);
const round = (x, d = 5) => (x == null || Number.isNaN(x) ? x : Math.round(x * 10 ** d) / 10 ** d);
const ci = (c) => ({ point: round(c.point), lo: round(c.lo), hi: round(c.hi) });

function git(cmd) {
  try {
    return execSync(`git ${cmd}`, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

const results = {
  meta: {
    date: new Date().toISOString(),
    quick: QUICK,
    reportable: !QUICK && ONLY.length === 4,
    commit: git('rev-parse HEAD'),
    preregistrationCommit: git('log -1 --format=%H -- eval/sim/preregistration.json'),
    preregistrationModifiedSinceCommit: git('status --porcelain -- eval/sim/preregistration.json') !== '',
    N: { A: NA, B: NB, C: COHORT, D: ND },
    bootstrapResamples: R,
    implementationNotes: [
      'P3 has two CIs per scenario; their bootstrap seeds are phase5-boot-P3-<scenario>-adaptive and -diff.',
      'P4 has one CI per scenario and learning model: seed phase5-boot-P4-<scenario>-<learning>.',
      'P5 sub-conditions: seed phase5-boot-P5-<scenario>-n<n>; P6: phase5-boot-P6-<world>-lift<lift>.',
      'Study D applies the retry thresholds (RETRY) without the 4-per-skill session cap, as sim:scaffold did (6 main questions on one skill).',
    ],
  },
  A: {},
  B: {},
  C: {},
  D: {},
  criteria: [],
};
const crit = Object.fromEntries(prereg.criteria.map((c) => [c.id, { id: c.id, metric: c.metric, rule: c.pass, subs: [] }]));
const addSub = (id, sub) => crit[id].subs.push(sub);
const best = (vals, dir) => Object.entries(vals).sort((a, b) => (dir === 'min' ? a[1] - b[1] : b[1] - a[1]))[0][0];

// =====================================================================================================
if (ONLY.includes('A')) {
  for (const id of S.A.scenarios) {
    const sc = scenario(id);
    const seed = `phase5-A-${id}`;
    const bank = makeBank(sc, rng(`${seed}|bank`));
    const runs = {};
    for (const policy of ['adaptive', ...BASELINES]) {
      runs[policy] = runAssessment({ sc, seed, policy, N: NA, budgets: S.A.budgets, bank, rangeStudents: SMOKE ? 5 : QUICK ? 50 : S.A.rangeCoverageStudents });
    }
    if (['M0', 'M1a', 'M1b'].includes(id)) {
      const est = estimateBank({ sc, seed: `${seed}-est`, bank, n: 20, k: 10 });
      runs['adaptive-est'] = runAssessment({ sc, seed, policy: 'adaptive-est', N: NA, budgets: S.A.budgets, bank, estParams: est });
    }
    const summary = {};
    for (const [policy, r] of Object.entries(runs)) {
      summary[policy] = {
        budgets: Object.fromEntries(
          S.A.budgets.map((b) => {
            const m = r.at[b];
            return [b, { brier: round(mean(m.brier)), brierWeighted: round(mean(m.brierW)), accuracy: round(mean(m.acc)), decided: round(mean(m.decided)), wrongDecisions: round(mean(m.wrong)), falseMastery: round(ratioStat([sum(m.fmNum), sum(m.fmDen)])) }];
          })
        ),
        brier10: ci(boot([r.at[10].brier], meanStat, `phase5-boot-chart-brier-${id}-${policy}`)),
        falseMastery20: ci(boot([r.at[20].fmNum, r.at[20].fmDen], ratioStat, `phase5-boot-chart-fm-${id}-${policy}`)),
        stepBrier: r.stepBrier.map((x) => round(x)),
        ece10: round(ece(r.calib.p, r.calib.truth)),
        rangeCoverage10: round(r.rangeCoverage),
        allDecided: r.allDecided,
        questionsPerLevel: Object.fromEntries(Object.entries(r.questionsPerLevel).map(([l, v]) => [l, round(v, 3)])),
        questionsPerSkill: r.questionsPerSkill.map((v) => round(v, 3)),
      };
    }
    // Brier differences against every baseline (secondary)
    summary.adaptiveVsBaselines10 = Object.fromEntries(BASELINES.map((bl) => [bl, ci(boot([runs.adaptive.at[10].brier, runs[bl].at[10].brier], diffStat, `phase5-boot-sec-${id}-${bl}`))]));
    results.A[id] = { name: sc.name, ...summary };

    // ---- criteria ----
    const brierComp = best(Object.fromEntries(BASELINES.map((bl) => [bl, mean(runs[bl].at[10].brier)])), 'min');
    if (id === 'M0') {
      const c = boot([runs.adaptive.at[10].brier, runs[brierComp].at[10].brier], relReduction, `phase5-boot-P1-${id}`);
      addSub('P1', { scenario: id, comparator: brierComp, budget: 10, value: ci(c), pass: c.lo >= 0.15, rule: 'CI lower bound ≥ 0.15' });
    }
    if (prereg.criteria.find((x) => x.id === 'P2').scenarios.includes(id)) {
      const c = boot([runs.adaptive.at[10].brier, runs[brierComp].at[10].brier], diffStat, `phase5-boot-P2-${id}`);
      addSub('P2', { scenario: id, comparator: brierComp, budget: 10, value: ci(c), pass: c.hi <= 0.005, rule: 'CI upper bound ≤ +0.005' });
    }
    if (prereg.criteria.find((x) => x.id === 'P3').scenarios.includes(id)) {
      const fmOf = (pol) => ratioStat([sum(runs[pol].at[20].fmNum), sum(runs[pol].at[20].fmDen)]);
      const fmComp = best(Object.fromEntries(BASELINES.map((bl) => [bl, fmOf(bl)])), 'min');
      const a = runs.adaptive.at[20];
      const c = runs[fmComp].at[20];
      const own = boot([a.fmNum, a.fmDen], ratioStat, `phase5-boot-P3-${id}-adaptive`);
      const diff = boot([a.fmNum, a.fmDen, c.fmNum, c.fmDen], ratioDiffStat, `phase5-boot-P3-${id}-diff`);
      addSub('P3', { scenario: id, comparator: fmComp, budget: 20, value: ci(own), diff: ci(diff), pass: own.hi <= 0.05 && diff.hi <= 0.02, rule: 'adaptive CI upper ≤ 0.05 and (adaptive − comparator) CI upper ≤ 0.02' });
    }
    log(`A ${id}: Brier@10 adaptive ${mean(runs.adaptive.at[10].brier).toFixed(4)}, ${BASELINES.map((b) => `${b} ${mean(runs[b].at[10].brier).toFixed(4)}`).join(', ')}`);
  }
}

function sum(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s;
}

// =====================================================================================================
if (ONLY.includes('B')) {
  const PRACTICE = ['adaptive-scaffold', 'adaptive-plain', 'fixed', 'fixed-medium', 'random'];
  const cells = [];
  for (const id of [...S.B.primaryScenarios, ...S.B.secondaryScenarios]) for (const learning of Object.keys(S.B.learningModels)) cells.push({ id, learning, lift: S.B.lift });
  for (const lift of S.B.secondaryLifts) for (const learning of Object.keys(S.B.learningModels)) cells.push({ id: 'M0', learning, lift });
  for (const { id, learning, lift } of cells) {
    const sc = scenario(id);
    const seed = `phase5-B-${id}-${learning}-lift${lift}`;
    const bank = makeBank(sc, rng(`${seed}|bank`));
    const runs = Object.fromEntries(PRACTICE.map((policy) => [policy, runPractice({ sc, seed, policy, N: NB, bank, learning, lift, budget: S.B.questions, learningModels: S.B.learningModels })]));
    const key = `${id}|${learning}|lift${lift}`;
    results.B[key] = {
      scenario: id,
      learning,
      lift,
      primary: S.B.primaryScenarios.includes(id) && lift === S.B.lift,
      policies: Object.fromEntries(
        PRACTICE.map((p) => [p, { gain: ci(boot([runs[p].gain], meanStat, `phase5-boot-chart-gain-${key}-${p}`)), brier: round(mean(runs[p].brier)), ...runs[p].practice }])
      ),
    };
    if (S.B.primaryScenarios.includes(id) && lift === S.B.lift) {
      const comp = best(Object.fromEntries(BASELINES.map((bl) => [bl, mean(runs[bl].gain)])), 'max');
      const c = boot([runs['adaptive-scaffold'].gain, runs[comp].gain], diffStat, `phase5-boot-P4-${id}-${learning}`);
      const pass = learning === 'L-flat' ? c.lo >= -0.01 : c.lo > 0;
      addSub('P4', { scenario: id, learning, comparator: comp, value: ci(c), pass, rule: learning === 'L-flat' ? 'CI lower bound ≥ −0.01' : 'CI lower bound > 0' });
    }
    log(`B ${key}: gain ${PRACTICE.map((p) => `${p} ${(mean(runs[p].gain) * 100).toFixed(2)}pp`).join(', ')}`);
  }
}

// =====================================================================================================
if (ONLY.includes('C')) {
  const ks = [S.C.k, ...S.C.kSensitivity].sort((a, b) => a - b);
  for (const id of S.C.scenarios) {
    const sc = scenario(id);
    results.C[id] = {};
    for (const n of S.C.answersPerItem) {
      const out = runShrinkage({ sc, seed: `phase5-C-${id}-n${n}`, n, cohort: COHORT, ks });
      const e = out.errors;
      const means = Object.fromEntries(Object.entries(e).map(([k, v]) => [k, ci(boot([v], meanStat, `phase5-boot-chart-C-${id}-n${n}-${k}`))]));
      const main = e[`shrink${S.C.k}`];
      results.C[id][n] = { banks: out.nBanks, studentsPerBank: out.studentsPerBank, items: out.items, meanError: means };
      if ((id === 'M1a' || id === 'M1b') && n === 20) {
        const c = boot([main, e.label], diffStat, `phase5-boot-P5-${id}-n${n}`);
        addSub('P5', { scenario: id, n, value: ci(c), pass: c.hi < 0, rule: 'CI upper bound of (shrinkage − label) < 0' });
      }
      if (id === 'M0') {
        const c = boot([main, e.label], ratioMinusOne, `phase5-boot-P5-${id}-n${n}`);
        addSub('P5', { scenario: id, n, value: ci(c), pass: c.hi <= 0.05, rule: 'CI upper bound of (shrinkage / label − 1) ≤ 0.05' });
      }
      log(`C ${id} n=${n}: ${Object.entries(e).map(([k, v]) => `${k} ${mean(v).toFixed(4)}`).join(', ')}`);
    }
  }
}

// EXPLORATORY (not pre-registered; kept apart from the criteria): study C with standard full-posterior EM
// responsibilities, added after the development run showed the pre-registered leave-one-out estimator is biased.
if (ONLY.includes('C') && !args.includes('--no-exploratory')) {
  results.exploratory = { note: 'NOT pre-registered. Study C repeated with full-posterior EM responsibilities (standard EM). No PASS/FAIL.', C: {} };
  for (const id of S.C.scenarios) {
    const sc = scenario(id);
    results.exploratory.C[id] = {};
    for (const n of S.C.answersPerItem) {
      const out = runShrinkage({ sc, seed: `phase5-C-${id}-n${n}`, n, cohort: COHORT, ks: [S.C.k], responsibility: 'full' });
      const e = out.errors;
      results.exploratory.C[id][n] = {
        meanError: Object.fromEntries(Object.entries(e).map(([k, v]) => [k, ci(boot([v], meanStat, `phase5-boot-expl-C-${id}-n${n}-${k}`))])),
        shrinkMinusLabel: ci(boot([e[`shrink${S.C.k}`], e.label], diffStat, `phase5-boot-expl-C-${id}-n${n}-diff`)),
      };
      log(`C (exploratory, full EM) ${id} n=${n}: ${Object.entries(e).map(([k, v]) => `${k} ${mean(v).toFixed(4)}`).join(', ')}`);
    }
  }
}

// =====================================================================================================
if (ONLY.includes('D')) {
  for (const id of S.D.worlds) {
    const sc = scenario(id);
    for (const lift of S.D.lifts) {
      const seed = `phase5-D-${id}-lift${lift}`;
      const bank = makeBank(sc, rng(`${seed}|bank`));
      const r = runHint({ sc, seed, N: ND, bank, lift, mainQuestions: S.D.mainQuestions, learnRate: S.B.learningModels['L-flat'].rate });
      const c = boot([r.brier.discounted, r.brier.unaided], diffStat, `phase5-boot-P6-${id}-lift${lift}`);
      results.D[`${id}|lift${lift}`] = {
        world: id,
        lift,
        brier: Object.fromEntries(Object.entries(r.brier).map(([h, v]) => [h, ci(boot([v], meanStat, `phase5-boot-chart-D-${id}-${lift}-${h}`))])),
        discountedMinusUnaided: ci(c),
        accuracy: r.accuracy,
        falseMastery: r.falseMastery,
        retriesPerStudent: round(r.retriesPerStudent, 3),
      };
      const limit = lift === 0 ? 0.005 : 0;
      addSub('P6', { scenario: id, lift, value: ci(c), pass: c.hi <= limit, rule: `CI upper bound ≤ ${limit}` });
      log(`D ${id} lift ${lift}: Brier discounted ${mean(r.brier.discounted).toFixed(4)}, unaided ${mean(r.brier.unaided).toFixed(4)}, ignored ${mean(r.brier.ignored).toFixed(4)}`);
    }
  }
}

// =====================================================================================================
results.criteria = Object.values(crit)
  .filter((c) => c.subs.length)
  .map((c) => ({ ...c, pass: c.subs.every((s) => s.pass) }));
console.log(`\nPre-registered criteria${QUICK ? ' (QUICK RUN: development only, not reportable)' : ''}:`);
const f = (x) => (x == null ? '–' : x.toFixed(4));
for (const c of results.criteria) {
  console.log(`${c.id}  ${c.pass ? 'PASS' : 'FAIL'}  ${c.metric}`);
  for (const s of c.subs) {
    const where = [s.scenario, s.learning, s.n != null ? `n=${s.n}` : null, s.lift != null ? `lift ${s.lift}` : null, s.comparator ? `vs ${s.comparator}` : null].filter(Boolean).join(', ');
    console.log(`      ${s.pass ? 'pass' : 'FAIL'}  ${where.padEnd(34)} ${f(s.value.point)} [${f(s.value.lo)}, ${f(s.value.hi)}]${s.diff ? `  diff ${f(s.diff.point)} [${f(s.diff.lo)}, ${f(s.diff.hi)}]` : ''}   (${s.rule})`);
  }
}
results.meta.seconds = Math.round((Date.now() - t0) / 1000);
const dir = path.join(ROOT, 'eval', 'sim', 'results');
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `phase5-${QUICK ? 'quick-' : ''}${ONLY.length < 4 ? ONLY.join('') + '-' : ''}${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(out, JSON.stringify(results, null, 2));
log(`Saved ${path.relative(ROOT, out)}`);

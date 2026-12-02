// EXPLORATORY post-hoc analysis (NOT pre-registered; decided 2026-12-02 after the Phase 5 results):
// study A again with the confirmation rule (decision.js). Same seeds, students, banks and answers as the
// pre-registered study A, so the comparison with it is paired. The Phase 5 verdict is not changed by this.
//   npm run sim:confirm             -> eval/sim/results/phase5-confirm-<date>.json
//   npm run sim:confirm -- --quick  development only (N = 300)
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
const POLICIES = ['adaptive', 'adaptive-confirm', 'fixed', 'fixed-medium', 'random'];
const BASELINES = ['fixed', 'fixed-medium', 'random'];
const t0 = Date.now();
const sum = (a) => a.reduce((s, x) => s + x, 0);
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const ci = (c) => ({ point: r5(c.point), lo: r5(c.lo), hi: r5(c.hi) });
const boot = (arrays, stat, seed) => bootstrap({ arrays, stat, resamples: R, seed });

const out = {
  meta: {
    exploratory: true,
    note: 'Post-hoc, NOT pre-registered. Study A with the confirmation rule. False mastery here = DECLARED mastered by the rule (fmDecl) unless named fmP95 (P ≥ 95 %, the pre-registered definition).',
    date: new Date().toISOString(),
    commit: execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(),
    N,
    bootstrapResamples: R,
    quick: QUICK,
  },
  scenarios: {},
};

for (const id of prereg.studies.A.scenarios) {
  const sc = scenario(id);
  const seed = `phase5-A-${id}`; // the pre-registered study A seeds: same students and answers
  const bank = makeBank(sc, rng(`${seed}|bank`));
  const runs = {};
  for (const policy of POLICIES) {
    runs[policy] = runAssessment({
      sc,
      seed,
      policy: policy === 'adaptive-confirm' ? 'adaptive' : policy,
      N,
      budgets: BUDGETS,
      bank,
      confirmRule: policy === 'adaptive-confirm',
    });
  }
  const res = {};
  for (const [policy, r] of Object.entries(runs)) {
    res[policy] = Object.fromEntries(
      BUDGETS.map((b) => {
        const m = r.at[b];
        return [b, { brier: r5(mean(m.brier)), accuracy: r5(mean(m.acc)), fmP95: r5(sum(m.fmNum) / sum(m.fmDen)), fmDecl: r5(sum(m.fmDeclNum) / sum(m.fmDen)), declared: r5(mean(m.declared)) }];
      })
    );
    res[policy].fmDecl20 = ci(boot([r.at[20].fmDeclNum, r.at[20].fmDen], ratioStat, `phase5-confirm-fm-${id}-${policy}`));
    res[policy].brier10 = ci(boot([r.at[10].brier], meanStat, `phase5-confirm-brier-${id}-${policy}`));
  }
  // comparisons mirroring P1–P3 (same rules, but descriptive: no PASS/FAIL)
  const a = runs['adaptive-confirm'];
  const bComp = BASELINES.reduce((x, y) => (mean(runs[y].at[10].brier) < mean(runs[x].at[10].brier) ? y : x));
  const fComp = BASELINES.reduce((x, y) => (sum(runs[y].at[20].fmDeclNum) / sum(runs[y].at[20].fmDen) < sum(runs[x].at[20].fmDeclNum) / sum(runs[x].at[20].fmDen) ? y : x));
  res.compare = {
    brierComparator: bComp,
    brier10VsComparator: ci(boot([a.at[10].brier, runs[bComp].at[10].brier], diffStat, `phase5-confirm-d-${id}`)),
    brier10VsAdaptive: ci(boot([a.at[10].brier, runs.adaptive.at[10].brier], diffStat, `phase5-confirm-da-${id}`)),
    fmComparator: fComp,
    fmDecl20VsComparator: ci(boot([a.at[20].fmDeclNum, a.at[20].fmDen, runs[fComp].at[20].fmDeclNum, runs[fComp].at[20].fmDen], ratioDiffStat, `phase5-confirm-fd-${id}`)),
    fmDecl20VsAdaptiveP95: ci(boot([a.at[20].fmDeclNum, a.at[20].fmDen, runs.adaptive.at[20].fmNum, runs.adaptive.at[20].fmDen], ratioDiffStat, `phase5-confirm-fa-${id}`)),
  };
  out.scenarios[id] = { name: sc.name, ...res };
  const pc = (x) => `${(x * 100).toFixed(2)} %`;
  console.log(
    `[${Math.round((Date.now() - t0) / 1000)} s] ${id}: false mastery@20 adaptive(P≥95) ${pc(res.adaptive[20].fmP95)} -> with rule ${pc(res['adaptive-confirm'][20].fmDecl)} [${pc(res['adaptive-confirm'].fmDecl20.lo)}, ${pc(res['adaptive-confirm'].fmDecl20.hi)}]; ${fComp} ${pc(res[fComp][20].fmDecl)} | Brier@10 ${res.adaptive[10].brier} -> ${res['adaptive-confirm'][10].brier} (${bComp} ${res[bComp][10].brier}) | declared@20 ${pc(res.adaptive[20].declared)} -> ${pc(res['adaptive-confirm'][20].declared)}`
  );
}
const dir = path.join(ROOT, 'eval', 'sim', 'results');
const file = path.join(dir, `phase5-${QUICK ? 'quick-' : ''}confirm-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`Saved ${path.relative(ROOT, file)}`);

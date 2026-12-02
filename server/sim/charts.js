// Phase 5: draw the six result charts from a results file (no re-run needed).
//   npm run sim:charts               newest eval/sim/results/phase5-<date>.json -> docs/results/phase5/*.svg
//   npm run sim:charts -- <file>
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { lineChart, dotChart } from './svg.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(ROOT, 'eval', 'sim', 'results');
const file = process.argv[2] || path.join(dir, fs.readdirSync(dir).filter((f) => /^phase5-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().at(-1));
const R = JSON.parse(fs.readFileSync(file, 'utf8'));
const OUT = path.join(ROOT, '..', 'docs', 'results', 'phase5');
fs.mkdirSync(OUT, { recursive: true });
const write = (name, svg) => {
  fs.writeFileSync(path.join(OUT, name), svg);
  console.log(`wrote docs/results/phase5/${name}`);
};
const POLICIES = ['adaptive', 'fixed', 'fixed-medium', 'random']; // slot = index, same colour in every chart
const r4 = (x) => Math.round(x * 10000) / 10000;
const v = (name, c, slot) => ({ name, slot, point: r4(c.point), lo: r4(c.lo), hi: r4(c.hi) });
const N = R.meta.N;

// 1. Brier vs number of questions (M0)
write(
  '1-brier-vs-questions.svg',
  lineChart({
    title: 'Assessment: error vs number of questions (correct model, M0)',
    subtitle: `Brier score of P(mastered) over 5 skills, mean of ${N.A} simulated students. Lower is better.`,
    xLabel: 'questions asked',
    yLabel: 'Brier score',
    series: POLICIES.map((p, i) => ({ name: p, slot: i, points: R.A.M0[p].stepBrier.map((y, t) => [t + 1, y]) })),
  })
);

// 2. Robustness: Brier at 10 questions per scenario
const scen = Object.keys(R.A);
write(
  '2-robustness-brier-by-scenario.svg',
  dotChart({
    title: 'Assessment after 10 questions, in every simulated world',
    subtitle: 'Brier score with 95 % bootstrap CI. M0 = engine\'s model is right; M1–M7 = deliberately wrong.',
    yLabel: 'Brier score (lower is better)',
    groups: scen.map((id) => ({ label: id, values: POLICIES.map((p, i) => v(p, R.A[id][p].brier10, i)) })),
  })
);

// 3. False mastery at 20 questions
write(
  '3-false-mastery-by-scenario.svg',
  dotChart({
    title: 'False mastery after 20 questions',
    subtitle: 'Share of truly NOT mastered skills shown as mastered (P ≥ 95 %), 95 % CI. Dashed: pre-registered limit.',
    yLabel: 'false mastery',
    pct: true,
    refLine: { value: 0.05, label: 'limit 5 %' },
    groups: scen.map((id) => ({ label: id, values: POLICIES.map((p, i) => v(p, R.A[id][p].falseMastery20, i)) })),
  })
);

// 4. Shrinkage
const cGroups = [];
for (const [id, byN] of Object.entries(R.C)) {
  for (const [n, x] of Object.entries(byN)) {
    const vals = [v('label only', x.meanError.label, 0), v('shrinkage k=10', x.meanError.shrink10, 1), v('raw', x.meanError.raw, 2)];
    const ex = R.exploratory?.C?.[id]?.[n];
    if (ex) vals.push(v('shrinkage, standard EM (exploratory)', ex.meanError.shrink10, 3));
    cGroups.push({ label: `${id}\nn=${n}`, values: vals });
  }
}
write(
  '4-shrinkage-item-error.svg',
  dotChart({
    title: 'Estimating each question\'s difficulty from answers',
    subtitle: 'Mean error of an item\'s P(score ≥ 60 | mastered / not), 95 % CI, by world and answers per item.',
    yLabel: 'mean absolute error',
    height: 420,
    groups: cGroups,
  })
);

// 5. Practice
const PRACTICE = ['adaptive-scaffold', 'adaptive-plain', 'fixed', 'fixed-medium', 'random'];
const PSLOT = { 'adaptive-scaffold': 0, 'adaptive-plain': 4, fixed: 1, 'fixed-medium': 2, random: 3 };
const bKeys = Object.keys(R.B).filter((k) => R.B[k].primary);
write(
  '5-practice-mastery-gain.svg',
  dotChart({
    title: 'Practice: true mastery gained in 10 questions',
    subtitle: 'Skills that became truly mastered, as % of 5 skills; 95 % CI. Two assumed learning models.',
    yLabel: 'true mastery gain',
    pct: true,
    groups: bKeys.map((k) => ({ label: `${R.B[k].scenario}\n${R.B[k].learning}`, values: PRACTICE.map((p) => v(p, R.B[k].policies[p].gain, PSLOT[p])) })),
  })
);

// 6. Hint discount
write(
  '6-hint-discount.svg',
  dotChart({
    title: 'Counting hinted second attempts: discounted vs unaided vs ignored',
    subtitle: 'Brier score of the final P(mastered), 95 % CI, by world and true hint effect (lift).',
    yLabel: 'Brier score (lower is better)',
    groups: Object.values(R.D).map((d) => ({
      label: `${d.world}\nlift ${d.lift}`,
      values: ['discounted', 'unaided', 'ignored'].map((h, i) => v(h, d.brier[h], i)),
    })),
  })
);

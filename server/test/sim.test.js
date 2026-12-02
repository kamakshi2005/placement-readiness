// Phase 5 simulation study: the world, policies, estimators and statistics behave as pre-registered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { scenario, makeBank, makeStudent, answer, successProb, SKILLS, humpCurves } from '../sim/world.js';
import { fixedPlan, runAssessment } from '../sim/policies.js';
import { estimateItems } from '../sim/estimators.js';
import { bootstrap, meanStat, ece } from '../sim/stats.js';
import { rng, gaussian, probit, normCdf } from '../sim/random.js';
import { lineChart, dotChart } from '../sim/svg.js';
import { traceSkill, bayesUpdate, likelihoods, levelParams } from '../src/services/mastery/bkt.js';
import { betaCdf } from '../src/utils/beta.js';

const prereg = JSON.parse(fs.readFileSync(new URL('../eval/sim/preregistration.json', import.meta.url), 'utf8'));

test('the simulated skills are the pre-registered ones', () => {
  assert.deepEqual(SKILLS, prereg.world.skills);
});

test('M1a mislabels about 30 % of items; M1b makes every item one level harder', () => {
  let off = 0, total = 0;
  for (let b = 0; b < 40; b++) {
    const bank = makeBank(scenario('M1a'), rng(`t|M1a|${b}`));
    for (const sk of bank) for (const items of Object.values(sk)) for (const it of items) {
      total++;
      if (it.trueLevel !== it.label) off++;
    }
  }
  assert.ok(Math.abs(off / total - 0.3) < 0.02, `mislabelled share ${off / total}`);
  const hb = makeBank(scenario('M1b'), rng('t|M1b'));
  for (const sk of hb) {
    assert.ok(sk.easy.every((i) => i.trueLevel === 'medium'));
    assert.ok(sk.medium.every((i) => i.trueLevel === 'hard'));
    assert.ok(sk.hard.every((i) => i.trueLevel === 'veryhard'));
  }
});

test('item guess/slip vary ±30 % around the level and stay within the engine floors', () => {
  const bank = makeBank(scenario('M0'), rng('t|M0'));
  const med = bank.flatMap((s) => s.medium);
  assert.ok(med.every((i) => i.guess >= 0.14 - 1e-9 && i.guess <= 0.26 + 1e-9 && i.slip >= 0.1 && i.slip <= 0.13 + 1e-9));
  const m3a = makeBank(scenario('M3a'), rng('t|M3a')).flatMap((s) => s.medium);
  assert.ok(m3a.every((i) => i.guess >= 0.29 - 1e-9));
});

test('M4a / M4b true base rates differ from the priors as pre-registered', () => {
  for (const [id, want] of [['M4a', [0.1, 0.2, 0.3]], ['M4b', [0.3, 0.6, 0.85]], ['M0', [0.15, 0.35, 0.6]]]) {
    const sc = scenario(id);
    const n = 20000;
    const c = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const s = makeStudent(sc, `t-${id}`, i);
      for (let k = 0; k < 3; k++) if (s.skills[k].mastered) c[k]++;
    }
    c.forEach((x, k) => assert.ok(Math.abs(x / n - want[k]) < 0.015, `${id} s${k}: ${x / n} vs ${want[k]}`));
  }
});

test('M2b: continuous ability gives the pre-registered base rates', () => {
  const sc = scenario('M2b');
  let m = 0;
  for (let i = 0; i < 20000; i++) if (makeStudent(sc, 't-m2b', i).skills[0].mastered) m++;
  assert.ok(Math.abs(m / 20000 - 0.15) < 0.015);
  assert.ok(Math.abs(probit(normCdf(0.7)) - 0.7) < 1e-6);
});

test('M2a hump curves keep the item guess/slip but change the shape', () => {
  const h = humpCurves(0.2, 0.1);
  assert.ok(Math.abs(betaCdf(0.6, h.a, 2) - 0.1) < 1e-6);
  assert.ok(Math.abs(1 - betaCdf(0.6, 2, h.b) - 0.2) < 1e-6);
  assert.ok(h.a > 1 && h.b > 1); // humps, not one-sided
});

test('M7: answers in one session are correlated through the day effect', () => {
  const corr = (id) => {
    const sc = scenario(id);
    const bank = makeBank(sc, rng(`t|${id}|bank`));
    const xs = [], ys = [];
    for (let i = 0; i < 4000; i++) {
      const s = makeStudent(sc, `t-${id}`, i);
      s.skills.forEach((x) => (x.mastered = false)); // same state: only shared noise can correlate them
      xs.push(answer(sc, `t-${id}`, s, 0, bank[0].medium[0], 0).score);
      ys.push(answer(sc, `t-${id}`, s, 1, bank[1].medium[0], 0).score);
    }
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
    let n = 0, dx = 0, dy = 0;
    xs.forEach((x, i) => { n += (x - mx) * (ys[i] - my); dx += (x - mx) ** 2; dy += (ys[i] - my) ** 2; });
    return n / Math.sqrt(dx * dy);
  };
  assert.ok(Math.abs(corr('M0')) < 0.05);
  assert.ok(corr('M7') > 0.12); // sd 12 vs score sd ~21–27 (clamped at 0): r ≈ 0.18–0.23
});

test('common random numbers: the same student, item and attempt always give the same score', () => {
  const sc = scenario('M0');
  const bank = makeBank(sc, rng('t|crn'));
  const s = makeStudent(sc, 't-crn', 7);
  const a = answer(sc, 't-crn', s, 2, bank[2].hard[3], 0);
  const b = answer(sc, 't-crn', makeStudent(sc, 't-crn', 7), 2, bank[2].hard[3], 0);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, answer(sc, 't-crn', s, 2, bank[2].hard[3], 1));
});

test('the numerical success probability matches simulated answers', () => {
  const sc = scenario('M0');
  const bank = makeBank(sc, rng('t|sp'));
  const item = bank[0].medium[0];
  for (const mastered of [true, false]) {
    let good = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const s = makeStudent(sc, 't-sp', i);
      s.skills[0].mastered = mastered;
      if (answer(sc, 't-sp', s, 0, item, 0).score >= 60) good++;
    }
    assert.ok(Math.abs(good / n - successProb(sc, item, { mastered })) < 0.012, `${mastered}: ${good / n} vs ${successProb(sc, item, { mastered })}`);
  }
});

test('the fixed policy follows the Module 3 planner: gaps first (required before nice), difficulty from the status', () => {
  assert.deepEqual(fixedPlan(), [
    { k: 0, level: 'easy' },
    { k: 1, level: 'medium' },
    { k: 3, level: 'easy' },
    { k: 4, level: 'medium' },
    { k: 2, level: 'medium' },
  ]);
});

test('the incremental mastery update equals the engine trace (traceSkill)', () => {
  const ev = [
    { score: 72, weight: 0.93, level: 'medium' },
    { score: 15, weight: 0.6, level: 'hard' },
    { score: 88, weight: 1, level: 'easy' },
  ];
  let p = 0.35;
  for (const e of ev) p = bayesUpdate(p, likelihoods(e.score, levelParams(e.level)), e.weight);
  assert.ok(Math.abs(p - traceSkill(0.35, ev).p) < 1e-12);
});

test('assessment runner: budgets, adaptive caps and paired students', () => {
  const sc = scenario('M0');
  const bank = makeBank(sc, rng('t|ar'));
  const a = runAssessment({ sc, seed: 't-ar', policy: 'adaptive', N: 40, budgets: [5, 10, 20], bank });
  const f = runAssessment({ sc, seed: 't-ar', policy: 'fixed-medium', N: 40, budgets: [5, 10, 20], bank });
  assert.equal(a.at[10].brier.length, 40);
  assert.ok(a.questionsPerSkill.every((q) => q <= 4)); // cap 4 per skill
  assert.deepEqual(f.questionsPerSkill, [4, 4, 4, 4, 4]);
  // same students: denominators of false mastery (truly not-mastered skills) are identical
  assert.deepEqual(Array.from(a.at[20].fmDen), Array.from(f.at[20].fmDen));
});

test('estimator: recovers known guess/slip when the students\' states are (almost) known; shrinkage pulls to the label', () => {
  const items = [{ id: 'x', label: 'medium' }];
  const r = rng('t-est');
  const answers = [];
  const truth = new Map();
  for (let s = 0; s < 4000; s++) {
    const m = r() < 0.5;
    truth.set(String(s), m);
    const good = m ? r() > 0.3 : r() < 0.4; // true slip 0.3, guess 0.4
    answers.push({ student: String(s), skill: 0, itemId: 'x', score: good ? 80 : 20, confidence: 1 });
  }
  const prior = (s) => (truth.get(s) ? 0.9999 : 0.0001);
  const raw = estimateItems({ items, answers, prior, mode: 'raw' }).get('x');
  assert.ok(Math.abs(raw.guess - 0.4) < 0.03 && Math.abs(raw.slip - 0.3) < 0.03, JSON.stringify(raw));
  const few = answers.slice(0, 4);
  const sh = estimateItems({ items, answers: few, prior, mode: 'shrink', k: 1e6 }).get('x');
  assert.ok(Math.abs(sh.guess - 0.2) < 1e-3 && Math.abs(sh.slip - 0.1) < 1e-3); // k huge -> the label
});

test('bootstrap: the CI of a mean matches the textbook ±1.96·sd/√n', () => {
  const r = rng('t-boot');
  const xs = Float64Array.from({ length: 2000 }, () => gaussian(r));
  const c = bootstrap({ arrays: [xs], stat: meanStat, seed: 'b' });
  const half = (c.hi - c.lo) / 2;
  assert.ok(Math.abs(half - 1.96 / Math.sqrt(2000)) < 0.006, `half-width ${half}`);
  assert.ok(c.lo < c.point && c.point < c.hi);
});

test('ECE: perfectly calibrated -> ~0, always-wrong -> 1', () => {
  assert.equal(ece([1, 1, 0, 0], [0, 0, 1, 1]), 1);
  assert.ok(ece([0.25, 0.25, 0.25, 0.25], [1, 0, 0, 0]) < 1e-12);
});

test('SVG charts are well-formed and escape text', () => {
  const svgs = [
    lineChart({ title: 'A & B', xLabel: 'x', yLabel: 'y', series: [{ name: 'a<b', points: [[1, 0.1], [2, 0.05]] }, { name: 'c', points: [[1, 0.2], [2, 0.1]] }] }),
    dotChart({ title: 't', yLabel: 'y', groups: [{ label: 'M0', values: [{ name: 'adaptive', point: 0.04, lo: 0.03, hi: 0.05 }] }], refLine: { value: 0.05, label: 'limit' } }),
  ];
  for (const s of svgs) {
    assert.ok(s.startsWith('<svg') && s.trim().endsWith('</svg>'));
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|#)/.test(s), 'unescaped &');
    const open = (s.match(/<(g|text|svg)\b/g) || []).length;
    const close = (s.match(/<\/(g|text|svg)>/g) || []).length;
    assert.equal(open, close);
  }
});

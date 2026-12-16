// Phase 7 (D2): every aptitude template × 2 000 seeds. The right answer is recomputed by an INDEPENDENT solver
// written here (not the template's own code) and must be the marked option.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES } from '../src/services/aptitude/templates/index.js';
import { isClean, fmt } from '../src/services/aptitude/options.js';
import { APTITUDE_TOPICS } from '../src/config/domains.js';

const g = (a, b) => (b ? g(b, a % b) : a);
const l = (a, b) => (a * b) / g(a, b);
const near = (a, b) => Math.abs(a - b) < 1e-6;

// Independent solvers: from the question's inputs (params) to the answer, by a different route where possible
const SOLVE = {
  'pct-of': ({ p, x }) => (x / 100) * p,
  'pct-change': ({ old, nw }) => (Math.abs(nw - old) * 100) / old,
  'pct-successive': ({ x, y }) => 100 * (1 + x / 100) * (1 + y / 100) - 100,
  'pl-percent': ({ cp, sp }) => (Math.abs(sp - cp) / cp) * 100,
  'pl-cost': ({ sp, pct }) => (sp * 100) / (100 + pct),
  'pl-marked': ({ cp, d, p }) => (cp * (100 + p)) / (100 - d),
  'ratio-share': ({ total, a, b }) => total - (total * b) / (a + b),
  'ratio-add': ({ a, b, n, c, d }) => a * ((n * (d - c)) / (b * c - a * d)),
  'ratio-mixture': ({ a, b, c, d, total }) => (total * a) / (a + b) / (c / d) - (total * b) / (a + b),
  'avg-list': ({ xs }) => xs.reduce((s, x) => s + x, 0) / xs.length,
  'avg-added': ({ n, A, B }) => B + n * (B - A),
  'avg-middle': ({ m, A, x, y }) => m * (x + y) - (2 * m - 1) * A,
  'ns-hcf': ({ x, y }) => g(x, y),
  'ns-bells': ({ xs }) => xs.reduce(l),
  'ns-remainder': ({ xs, r }) => {
    for (let k = r + 1; ; k++) if (xs.every((d) => k % d === r)) return k; // brute force, other than r itself
  },
  'si-basic': ({ P, R, T }) => (P * R * T) / 100,
  'ci-two-years': ({ P, R }) => P * (1 + R / 100) ** 2 - P,
  'ci-si-diff': ({ R, D }) => D / (R / 100) ** 2,
  'tw-men-days': ({ m1, d1, m2 }) => (m1 * d1) / m2,
  'tw-together': ({ a, b }) => 1 / (1 / a + 1 / b),
  'tw-one-alone': ({ a, t }) => 1 / (1 / t - 1 / a),
  'tsd-convert': ({ kmh }) => (kmh * 1000) / 3600,
  'tsd-average': ({ x, y }) => (2 * 120) / (120 / x + 120 / y), // 120 km each way
  'tsd-platform': ({ L, kmh, t }) => ((kmh * 1000) / 3600) * t - L,
};

test('≥ 3 templates per topic, spread over easy / medium / hard, each with a solver', () => {
  for (const t of APTITUDE_TOPICS) {
    const ts = TEMPLATES.filter((x) => x.topic === t.id);
    assert.ok(ts.length >= 3, t.id);
    assert.deepEqual(new Set(ts.map((x) => x.level)), new Set(['easy', 'medium', 'hard']), t.id);
  }
  assert.ok(TEMPLATES.length >= 24);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length, 'unique ids');
  for (const t of TEMPLATES) assert.ok(SOLVE[t.id], `solver for ${t.id}`);
});

for (const t of TEMPLATES) {
  test(`template ${t.id}: 2 000 seeds — right answer marked, 4 unique clean options, no placeholders`, () => {
    const fillerShare = [];
    for (let seed = 0; seed < 2000; seed++) {
      const q = t.generate(seed);
      const want = SOLVE[t.id](q.params);
      const where = `${t.id} seed ${seed}: ${q.stem}`;
      assert.ok(near(want, q.answer), `${where} — solver ${want} vs template ${q.answer}`);
      assert.equal(q.options.length, 4, where);
      assert.equal(new Set(q.options).size, 4, `${where} — duplicate options ${q.options}`);
      assert.ok(near(q.values[q.correctIndex], want), `${where} — marked option ${q.values[q.correctIndex]} ≠ ${want}`);
      assert.equal(q.values.filter((v) => near(v, want)).length, 1, `${where} — exactly one correct option`);
      for (const v of q.values) assert.ok(isClean(v), `${where} — unclean option ${v}`);
      assert.equal(q.options[q.correctIndex], fmt(want, q.unit), where);
      assert.equal(q.distractorReasons[q.correctIndex], null, where);
      for (const text of [q.stem, ...q.solutionSteps, ...q.options]) {
        assert.doesNotMatch(text, /\$\{|undefined|NaN|Infinity|\[object/, `${where} — unrendered: ${text}`);
      }
      assert.ok(q.solutionSteps.at(-1).includes(fmt(want, q.unit === 'change%' ? 'change%' : q.unit)) || q.solutionSteps.at(-1).includes(fmt(want)), `${where} — last step "${q.solutionSteps.at(-1)}" must show ${fmt(want, q.unit)}`);
      fillerShare.push(q.distractorReasons.filter((r, i) => i !== q.correctIndex && r === null).length);
      // reproducible: same seed, same question
      if (seed < 20) assert.deepEqual(t.generate(seed), q);
    }
    // most wrong options should be real common mistakes, not filler values
    const mean = fillerShare.reduce((s, x) => s + x, 0) / fillerShare.length;
    assert.ok(mean <= 1.5, `${t.id}: on average ${mean.toFixed(2)} of 3 wrong options are fillers`);
  });
}

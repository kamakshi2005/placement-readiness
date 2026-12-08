// Bundled skill names "X (a, b)" -> skill X with detail "a, b" (2026-12-08; Module 2 rule, prompt v2)
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitBundledName } from '../src/services/skillNames.js';
import { unbundleSkills } from '../src/services/skills.js';

test('splitBundledName: main skill + detail; plain names unchanged', () => {
  assert.deepEqual(splitBundledName('python (pandas, scikit-learn)'), { name: 'python', detail: 'pandas, scikit-learn' });
  assert.deepEqual(splitBundledName('AWS (EC2, S3, Lambda)'), { name: 'AWS', detail: 'EC2, S3, Lambda' });
  assert.deepEqual(splitBundledName('Statistics (hypothesis testing, regression, A/B test analysis)'), {
    name: 'Statistics',
    detail: 'hypothesis testing, regression, A/B test analysis',
  });
  assert.deepEqual(splitBundledName('Node.js'), { name: 'Node.js', detail: null });
  assert.deepEqual(splitBundledName('Hibernate/JPA'), { name: 'Hibernate/JPA', detail: null });
  assert.deepEqual(splitBundledName('C++'), { name: 'C++', detail: null });
  assert.deepEqual(splitBundledName('(EC2)'), { name: '(EC2)', detail: null }); // only a bracket: left alone
  assert.deepEqual(splitBundledName('f(x) notation'), { name: 'f(x) notation', detail: null }); // bracket not at the end
});

test('unbundleSkills: resume strings and JD objects; duplicates after unbundling are merged', () => {
  const resume = unbundleSkills(['Python', 'python (pandas, NumPy)', 'SQL (PostgreSQL)', 'Git']);
  assert.deepEqual(resume.map((e) => e.name), ['Python', 'SQL', 'Git']);
  assert.equal(resume[0].detail, 'pandas, NumPy');
  assert.equal(resume[1].detail, 'PostgreSQL');
  assert.equal(resume[2].detail, null);

  const jd = unbundleSkills(
    [
      { name: 'Deep learning (PyTorch, TensorFlow)', importance: 'nice_to_have' },
      { name: 'Cloud platforms (AWS, GCP)', importance: 'nice_to_have' },
      { name: 'Python', importance: 'required' },
    ],
    (s) => s.name
  );
  assert.deepEqual(jd.map((e) => [e.name, e.item.importance, e.detail]), [
    ['Deep learning', 'nice_to_have', 'PyTorch, TensorFlow'],
    ['Cloud platforms', 'nice_to_have', 'AWS, GCP'],
    ['Python', 'required', null],
  ]);
});

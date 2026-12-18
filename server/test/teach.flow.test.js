// Phase 8 (A): teach-first rules, skill taxonomy, link allowlist, study assignment (pure parts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstEncounter, quickCheckPassed, afterQuickCheck, needsReteach, easierLevel, lessonLearnStep } from '../src/services/teach/flow.js';
import { assignGroups, shuffled } from '../src/services/teach/assignment.js';
import { listedCategory, groupOf, CATEGORIES } from '../src/config/skillTaxonomy.js';
import { hostAllowed } from '../src/config/linkAllowlist.js';
import { canonicalSkill } from '../src/services/skillNames.js';

test('first encounter: missing -> lesson first with "check me"; matched/partial/unknown -> quick check', () => {
  const tf = (status, extra = {}) => firstEncounter({ arm: 'teach_first', status, hasUnaidedAnswers: false, p: 0.3, ...extra });
  assert.deepEqual(tf('missing'), { action: 'lesson', offerCheck: true, why: 'missing' });
  for (const s of ['matched', 'partial', undefined]) assert.equal(tf(s).action, 'quick_check');
});

test('first encounter with earlier answers: no check; lesson only if P < 40 % (teach-first)', () => {
  assert.deepEqual(firstEncounter({ arm: 'teach_first', status: 'matched', hasUnaidedAnswers: true, p: 0.39 }), { action: 'lesson', offerCheck: false, why: 'answered_low' });
  assert.equal(firstEncounter({ arm: 'teach_first', status: 'missing', hasUnaidedAnswers: true, p: 0.4 }).action, 'practice');
  assert.equal(firstEncounter({ arm: 'practice_only', status: 'matched', hasUnaidedAnswers: true, p: 0.1 }).action, 'practice');
});

test('practice-only: never a lesson; missing -> practice, matched/partial -> the same quick check', () => {
  for (const status of ['missing', 'matched', 'partial', undefined]) {
    const r = firstEncounter({ arm: 'practice_only', status, hasUnaidedAnswers: false, p: 0.1 });
    assert.notEqual(r.action, 'lesson');
    assert.equal(r.action, status === 'missing' ? 'practice' : 'quick_check');
  }
  assert.equal(afterQuickCheck({ arm: 'practice_only', passed: false }), 'practice');
  assert.equal(afterQuickCheck({ arm: 'practice_only', passed: false, notLearned: true }), 'practice');
});

test('skip rule: score >= 75 AND P >= 60 %', () => {
  assert.equal(quickCheckPassed({ score: 75, pAfter: 0.6 }), true);
  assert.equal(quickCheckPassed({ score: 89, pAfter: 0.59 }), false, 'a lenient brief-answer score alone is not enough');
  assert.equal(quickCheckPassed({ score: 74, pAfter: 0.95 }), false);
  assert.equal(afterQuickCheck({ arm: 'teach_first', passed: true }), 'practice');
  assert.equal(afterQuickCheck({ arm: 'teach_first', passed: false }), 'needs_lesson');
  assert.equal(afterQuickCheck({ arm: 'teach_first', passed: true, notLearned: true }), 'needs_lesson');
});

test('re-teach: next answer < 40, or two in a row < 60; once; teach-first with a lesson only', () => {
  const base = { arm: 'teach_first', lessonShown: true, simplerShown: false };
  assert.equal(needsReteach({ ...base, scoresAfterLesson: [39] }), true);
  assert.equal(needsReteach({ ...base, scoresAfterLesson: [55] }), false);
  assert.equal(needsReteach({ ...base, scoresAfterLesson: [55, 59] }), true);
  assert.equal(needsReteach({ ...base, scoresAfterLesson: [55, 60] }), false);
  assert.equal(needsReteach({ ...base, scoresAfterLesson: [] }), false);
  assert.equal(needsReteach({ ...base, simplerShown: true, scoresAfterLesson: [10] }), false);
  assert.equal(needsReteach({ ...base, lessonShown: false, scoresAfterLesson: [10] }), false);
  assert.equal(needsReteach({ ...base, arm: 'practice_only', scoresAfterLesson: [10] }), false);
  assert.equal(easierLevel('hard'), 'medium');
  assert.equal(easierLevel('easy'), 'easy');
});

test('lesson learning step: only lessons READ between the previous answer and this one; the larger step wins', () => {
  const t = (m) => new Date(2026, 11, 17, 10, m);
  const views = [
    { kind: 'lesson', shownAt: t(1), closedAt: t(2), learn: true },
    { kind: 'simpler', shownAt: t(5), closedAt: t(6), learn: true },
    { kind: 'lesson', shownAt: t(8), closedAt: t(9), learn: false }, // "check me"
  ];
  assert.equal(lessonLearnStep(views, { before: t(3).getTime() }), 0.1);
  assert.equal(lessonLearnStep(views, { after: t(3).getTime(), before: t(7).getTime() }), 0.05);
  assert.equal(lessonLearnStep(views, { after: t(7).getTime(), before: t(10).getTime() }), 0, 'check me = no learning');
  assert.equal(lessonLearnStep(views, { before: t(10).getTime() }), 0.1);
});

test('taxonomy: related skills share a group (JavaScript/React, SQL/MongoDB); aliases resolve first; other = own group', () => {
  const cat = (n) => listedCategory(canonicalSkill(n));
  assert.equal(cat('JavaScript'), cat('React.js'));
  assert.equal(cat('SQL'), cat('Mongo'));
  assert.equal(cat('Node'), 'backend');
  assert.equal(cat('K8s'), 'devops-cloud');
  assert.equal(cat('Underwater basket weaving'), null);
  assert.equal(groupOf('other', 'figma'), 'other:figma');
  assert.equal(groupOf('backend', 'node.js'), 'backend');
  const all = Object.values(CATEGORIES).flat();
  assert.equal(new Set(all).size, all.length, 'no skill in two categories');
  for (const s of all) assert.equal(canonicalSkill(s), s, `${s} is listed in canonical form`);
});

test('link allowlist: host and subdomains only', () => {
  assert.equal(hostAllowed('developer.mozilla.org'), true);
  assert.equal(hostAllowed('www.w3schools.com'), true);
  assert.equal(hostAllowed('www.geeksforgeeks.org'), true);
  assert.equal(hostAllowed('evilmozilla.org'), false);
  assert.equal(hostAllowed('developer.mozilla.org.evil.com'), false);
  assert.equal(hostAllowed('example.com'), false);
  // official vendor docs (2026-12-18): exactly these hosts, not their parent sites
  for (const h of ['docs.aws.amazon.com', 'dev.mysql.com', 'expressjs.com', 'www.typescriptlang.org', 'jestjs.io', 'docs.github.com']) assert.equal(hostAllowed(h), true, h);
  for (const h of ['aws.amazon.com', 'amazon.com', 'github.com', 'typescriptlang.org', 'mysql.com']) assert.equal(hostAllowed(h), false, h);
});

test('assignment: first groups alternate (first = teach-first), deterministic, never reassigned', () => {
  const groups = ['web-frontend', 'databases', 'backend', 'devops-cloud', 'security'];
  const a = assignGroups({ groups, seed: 's1' });
  assert.deepEqual(a, assignGroups({ groups: [...groups].reverse(), seed: 's1' }), 'depends on the set and the seed only');
  assert.equal(a[0].arm, 'teach_first');
  assert.deepEqual(a.map((x) => x.arm), ['teach_first', 'practice_only', 'teach_first', 'practice_only', 'teach_first']);
  assert.deepEqual(assignGroups({ existing: a, groups, seed: 's1' }), [], 'existing groups keep their arm');
  // a later group goes to the arm with fewer groups (3 teach-first vs 2 practice-only)
  const later = assignGroups({ existing: a, groups: ['testing'], seed: 's1' });
  assert.deepEqual(later.map((x) => x.arm), ['practice_only']);
});

test('assignment: balanced over many students; the order really is random', () => {
  let firstGroupTeach = 0;
  const firsts = new Map();
  for (let i = 0; i < 400; i++) {
    const a = assignGroups({ groups: ['a', 'b', 'c', 'd'], seed: `u${i}` });
    assert.equal(a.filter((x) => x.arm === 'teach_first').length, 2);
    const fa = a.find((x) => x.group === 'a').arm;
    firsts.set(fa, (firsts.get(fa) || 0) + 1);
    firstGroupTeach += a[0].arm === 'teach_first';
  }
  assert.equal(firstGroupTeach, 400);
  const share = firsts.get('teach_first') / 400; // group "a" lands in either arm about half the time
  assert.ok(share > 0.4 && share < 0.6, String(share));
  assert.deepEqual(shuffled(['x', 'y', 'z'], 'k'), shuffled(['z', 'y', 'x'], 'k'));
});

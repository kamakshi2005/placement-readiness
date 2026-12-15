import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entropy, expectedInfoGain, predictedSuccess, practiceLevel, selectNext, needsStudyFirst, explainPick } from '../src/services/adaptive/selection.js';

test('entropy: 1 bit at 0.5, 0 at certainty', () => {
  assert.equal(entropy(0.5), 1);
  assert.equal(entropy(0), 0);
  assert.equal(entropy(1), 0);
});

test('information gain is highest in the uncertain middle and ~0 near certainty', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const mid = expectedInfoGain(0.5, level);
    assert.ok(mid > expectedInfoGain(0.05, level) && mid > expectedInfoGain(0.97, level), level);
    assert.ok(expectedInfoGain(0.001, level) < 0.01 && expectedInfoGain(0.999, level) < 0.01, level);
    assert.ok(mid > 0 && mid <= 1);
  }
});

test('when mastery looks likely, a hard question is more informative than an easy one', () => {
  assert.ok(expectedInfoGain(0.85, 'hard') > expectedInfoGain(0.85, 'easy'));
});

test('predicted success = P·(1 − slip) + (1 − P)·guess', () => {
  assert.ok(Math.abs(predictedSuccess(0.3, 'easy') - (0.3 * 0.9 + 0.7 * 0.35)) < 1e-9);
  assert.ok(Math.abs(predictedSuccess(1, 'hard') - 0.75) < 1e-9);
});

test('practice level: closest to 70 % predicted success', () => {
  assert.equal(practiceLevel(0.3), 'easy'); // easy 0.52, medium 0.41, hard 0.28
  assert.equal(practiceLevel(0.9), 'hard'); // hard 0.68 beats medium 0.83
});

const sk = (skill, p, extra = {}) => ({ skill, name: skill, importance: 'required', p, askedThisSession: 0, ...extra });

test('practice: weakest required skill first, never the same skill twice in a row', () => {
  const skills = [sk('docker', 0.2), sk('git', 0.5), sk('redis', 0.1, { importance: 'nice_to_have' })];
  assert.equal(selectNext({ goal: 'practice', skills }).skill, 'docker'); // required before nice-to-have
  assert.equal(selectNext({ goal: 'practice', skills, lastSkill: 'docker' }).skill, 'git');
  // if only the last skill remains, it may be asked again
  assert.equal(selectNext({ goal: 'practice', skills: [sk('docker', 0.2)], lastSkill: 'docker' }).skill, 'docker');
  assert.match(selectNext({ goal: 'practice', skills }).reason, /docker is your weakest required skill right now \(estimated 20 %\)/);
});

test('skips mastered, stopped and capped skills; null when nothing is left', () => {
  const skills = [sk('a', 0.97), sk('b', 0.3, { stopped: true }), sk('c', 0.3, { askedThisSession: 4 }), sk('d', 0.4)];
  assert.equal(selectNext({ goal: 'assess', skills }).skill, 'd');
  assert.equal(selectNext({ goal: 'assess', skills: skills.slice(0, 3) }), null);
});

test('assessment: prefers the more uncertain and the required skill', () => {
  const pick = selectNext({ goal: 'assess', skills: [sk('sure', 0.03), sk('unsure', 0.5)] });
  assert.equal(pick.skill, 'unsure');
  const imp = selectNext({ goal: 'assess', skills: [sk('req', 0.4), sk('nice', 0.5, { importance: 'nice_to_have' })] });
  assert.equal(imp.skill, 'req');
  assert.ok(imp.infoGain > 0 && /bits/.test(imp.details) && /tells us the most/.test(imp.reason));
});

test('study-first nudge: 3 answers this session and still below 40 %', () => {
  assert.equal(needsStudyFirst(3, 0.35), true);
  assert.equal(needsStudyFirst(2, 0.1), false);
  assert.equal(needsStudyFirst(3, 0.45), false);
});

test('practice reason: correct article, and no 70 % promise when it is out of reach', () => {
  const weak = selectNext({ goal: 'practice', skills: [sk('docker', 0.15)] });
  assert.match(weak.reason, /An easy question/);
  assert.match(weak.details, /challenging/);
  assert.doesNotMatch(weak.reason + weak.details, /70/);
  const mid = selectNext({ goal: 'practice', skills: [sk('docker', 0.75)] });
  assert.match(mid.details, /close to the ~70 %/);
});

test('Phase 7 B3: the reason describes the level ACTUALLY used, in at most 2 short sentences', () => {
  const pick = selectNext({ goal: 'practice', skills: [sk('javascript', 0.09)] });
  assert.equal(pick.level, 'easy');
  const used = explainPick(pick, 'medium'); // no unused easy item: a medium one is used
  assert.match(used.reason, /A medium question \(no unused easy question was left\)/);
  assert.equal(used.predictedSuccess, predictedSuccess(0.09, 'medium'));
  assert.match(used.reason, new RegExp(`about a ${Math.round(used.predictedSuccess * 100)} % chance`));
  assert.doesNotMatch(used.reason, /easy question gives/); // the old contradiction
  for (const goal of ['practice', 'assess']) {
    const r = selectNext({ goal, skills: [sk('docker', 0.3), sk('git', 0.6)] }).reason;
    assert.ok(r.split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length <= 2, r);
    assert.ok(r.length < 200, r);
  }
});

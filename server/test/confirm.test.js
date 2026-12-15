// Confirmation rule (2026-12-02): a skill is declared mastered only after ≥ 2 unaided answers and one
// confirming question asked at ≥ 95 % that kept it ≥ 95 %.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { masteryDecision } from '../src/services/mastery/decision.js';
import { selectNext } from '../src/services/adaptive/selection.js';
import { traceSkill } from '../src/services/mastery/bkt.js';

const step = (pBefore, pAfter, extra = {}) => ({ weight: 1, kind: 'main', pBefore, pAfter, ...extra });

test('one strong answer that crosses 95 % is "confirming", not mastered', () => {
  const d = masteryDecision(0.97, [step(0.6, 0.97)]);
  assert.equal(d.status, 'confirming');
  assert.equal(d.confirmed, false);
});

test('crossing then a confirming answer that keeps P ≥ 95 % -> mastered', () => {
  assert.equal(masteryDecision(0.99, [step(0.6, 0.97), step(0.97, 0.99)]).status, 'mastered');
});

test('the confirming answer must be asked AFTER crossing: two answers that only together cross are not enough', () => {
  assert.equal(masteryDecision(0.96, [step(0.3, 0.8), step(0.8, 0.96)]).status, 'confirming');
});

test('a confirming answer that drops P below 95 % -> not mastered; re-crossing needs a new confirmation', () => {
  assert.equal(masteryDecision(0.7, [step(0.6, 0.97), step(0.97, 0.7)]).status, 'developing');
  assert.equal(masteryDecision(0.96, [step(0.6, 0.97), step(0.97, 0.7), step(0.7, 0.96)]).status, 'confirming');
});

test('hinted retries, follow-ups and zero-weight answers do not count as unaided or as the confirmation', () => {
  const steps = [step(0.6, 0.97), step(0.97, 0.98, { kind: 'retry', hinted: true })];
  assert.equal(masteryDecision(0.98, steps).status, 'confirming');
  assert.equal(masteryDecision(0.98, [step(0.6, 0.97), step(0.97, 0.98, { kind: 'followup' })]).unaidedAnswers, 1);
  assert.equal(masteryDecision(0.98, [step(0.6, 0.97), step(0.97, 0.97, { weight: 0 })]).status, 'confirming');
});

test('below 95 % the old bands are unchanged', () => {
  assert.equal(masteryDecision(0.2, []).status, 'not_yet');
  assert.equal(masteryDecision(0.6, []).status, 'developing');
});

test('works on real traceSkill steps', () => {
  const { p, steps } = traceSkill(0.6, [
    { score: 95, weight: 1, level: 'hard' },
    { score: 95, weight: 1, level: 'hard' },
  ]);
  assert.ok(steps[0].pAfter >= 0.95);
  assert.equal(masteryDecision(p, steps).status, 'mastered');
});

test('selection asks the confirming question first (hard), most important skill first', () => {
  const skills = [
    { skill: 'a', name: 'A', importance: 'required', p: 0.4, askedThisSession: 1, confirmed: false },
    { skill: 'b', name: 'B', importance: 'nice_to_have', p: 0.97, askedThisSession: 1, confirmed: false },
    { skill: 'c', name: 'C', importance: 'required', p: 0.96, askedThisSession: 1, confirmed: false },
  ];
  // practice (decoupled default) and assessment with the 2026-12-02 rule
  for (const [goal, confirmInAssessment] of [['practice', false], ['assess', true]]) {
    const pick = selectNext({ goal, skills, confirmInAssessment });
    assert.equal(pick.skill, 'c');
    assert.equal(pick.level, 'hard');
    assert.equal(pick.confirming, true);
    assert.match(pick.reason, /looks mastered .* lucky streak/);
  }
});

test('confirmed skills are not asked; without the confirmed field P ≥ 95 % counts as confirmed (old behaviour)', () => {
  const pick = selectNext({ goal: 'assess', skills: [{ skill: 'x', name: 'X', importance: 'required', p: 0.97, confirmed: true }, { skill: 'y', name: 'Y', importance: 'required', p: 0.5 }] });
  assert.equal(pick.skill, 'y');
  assert.equal(selectNext({ goal: 'assess', skills: [{ skill: 'x', name: 'X', importance: 'required', p: 0.97 }] }), null);
});

test('the per-skill cap also limits confirming questions', () => {
  assert.equal(selectNext({ goal: 'practice', skills: [{ skill: 'x', name: 'X', importance: 'required', p: 0.97, askedThisSession: 4, confirmed: false }] }), null);
});

test('decoupled (default): an assessment does not ask confirming questions; P ≥ 95 % counts as measured', () => {
  const skills = [
    { skill: 'a', name: 'A', importance: 'required', p: 0.4, askedThisSession: 1, confirmed: false },
    { skill: 'c', name: 'C', importance: 'required', p: 0.96, askedThisSession: 1, confirmed: false },
  ];
  const pick = selectNext({ goal: 'assess', skills });
  assert.equal(pick.skill, 'a');
  assert.ok(!pick.confirming);
  assert.equal(selectNext({ goal: 'assess', skills: [skills[1]] }), null);
  // the next practice session asks it first
  const p = selectNext({ goal: 'practice', skills });
  assert.equal(p.skill, 'c');
  assert.equal(p.confirming, true);
  assert.match(p.reason, /looks mastered/);
});

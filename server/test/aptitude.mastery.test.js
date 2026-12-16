// Phase 7 (C2/D3): aptitude BKT (binary evidence) and the question-choice engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceTopic, aptLikelihoods, aptParams, aptPracticeLevel, aptPredictedSuccess, topicRange, buildAptitudeEvidence, aptitudeSnapshots } from '../src/services/aptitude/mastery.js';
import { chooseNext, APTITUDE_BLOCK } from '../src/services/aptitude/engine.js';
import { APTITUDE, APTITUDE_TOPICS } from '../src/config/domains.js';

const ev = (correct, level = 'medium', extra = {}) => ({ correct, level, weight: 1, ...extra });

test('binary likelihoods: right = [1 − slip, guess], wrong = [slip, 1 − guess]', () => {
  assert.deepEqual(aptLikelihoods(true, { guess: 0.25, slip: 0.1 }), [0.9, 0.25]);
  assert.deepEqual(aptLikelihoods(false, { guess: 0.25, slip: 0.1 }), [0.1, 0.75]);
  assert.equal(aptParams('easy').slip, 0.08);
  assert.equal(aptParams('hard').slip, 0.15);
});

test('4 right medium answers in a row from the 20 % prior reach ~98 % (plan: 20 → 47 → 76 → 92 → 98)', () => {
  const { steps } = traceTopic(APTITUDE.prior, [ev(true), ev(true), ev(true), ev(true)]);
  assert.deepEqual(steps.map((s) => Math.round(s.pAfter * 100)), [47, 76, 92, 98]);
});

test('learning step after the worked solution; a wrong answer divides the odds by 7.5 (medium)', () => {
  const noLearn = traceTopic(0.5, [ev(false)]).p;
  assert.ok(Math.abs(noLearn / (1 - noLearn) - 1 / 7.5) < 1e-9);
  const withLearn = traceTopic(0.5, [ev(false, 'medium', { learnBefore: true })]);
  assert.ok(Math.abs(withLearn.steps[0].pBefore - (0.5 + 0.5 * APTITUDE.learnPerQuestion)) < 1e-12);
});

test('timed out = wrong at half weight: moves P less than a wrong answer', () => {
  const wrong = traceTopic(0.6, [ev(false)]).p;
  const half = traceTopic(0.6, [{ ...ev(false), weight: 0.5 }]).p;
  assert.ok(half > wrong && half < 0.6);
});

test('practice level moves easy → hard as P rises; predicted success is monotone in P', () => {
  assert.equal(aptPracticeLevel(0.2), 'easy');
  assert.equal(aptPracticeLevel(0.92), 'hard');
  for (const l of ['easy', 'medium', 'hard']) assert.ok(aptPredictedSuccess(0.8, l) > aptPredictedSuccess(0.3, l));
});

test('range narrows with consistent evidence and contains the estimate', () => {
  const few = topicRange(APTITUDE.prior, [ev(true)], 's');
  const many = topicRange(APTITUDE.prior, Array.from({ length: 8 }, (_, i) => ev(true, 'medium', { learnBefore: i > 0 })), 's');
  assert.ok(many.high - many.low < few.high - few.low);
  const p = traceTopic(APTITUDE.prior, [ev(true)]).p;
  assert.ok(few.low <= p && p <= few.high);
});

test('evidence + snapshots from sessions: only answered questions, learning after the first, confirmation rule', () => {
  const q = (index, topic, level, correct, extra = {}) => ({ index, topic, level, correct, chosenIndex: 0, stem: 's', answeredAt: new Date(2026, 11, 1, 10, index), ...extra });
  const sessions = [
    { _id: 'a', createdAt: new Date(2026, 11, 1), questions: [q(0, 'percentages', 'easy', true), q(1, 'percentages', 'medium', true), q(2, 'percentages', 'medium', true), { index: 3, topic: 'averages', level: 'easy' }] },
    { _id: 'b', createdAt: new Date(2026, 11, 2), questions: [q(0, 'percentages', 'hard', true), q(1, 'percentages', 'hard', true), q(2, 'time-work', 'easy', false, { chosenIndex: undefined, timedOut: true })] },
  ];
  const ev = buildAptitudeEvidence(sessions);
  assert.equal(ev.get('percentages').length, 5);
  assert.equal(ev.has('averages'), false, 'unanswered question = no evidence');
  assert.deepEqual(ev.get('percentages').map((e) => e.learnBefore), [false, true, true, true, true]);
  assert.equal(ev.get('time-work')[0].weight, 0.5);
  const snaps = aptitudeSnapshots('u1', sessions);
  const pct = snaps.find((s) => s.skill === 'aptitude:percentages');
  assert.equal(pct.domain, 'aptitude');
  assert.equal(pct.status, 'mastered', 'two hard answers asked at ≥ 95 % confirm it');
  assert.equal(snaps.find((s) => s.skill === 'aptitude:time-work').status, 'not_yet');
});

// ---------------- engine ----------------
const topics = (over = {}) => APTITUDE_TOPICS.map((t) => ({ id: t.id, name: t.name, p: 0.2, status: 'not_yet', ...over[t.id] }));
const asked = (...xs) => xs.map(([topic, correct, level = 'easy']) => ({ topic, correct, level, answered: true }));

test('first question: recommended order breaks the tie; the topic card comes first', () => {
  const pick = chooseNext({ topics: topics(), asked: [], length: 15 });
  assert.equal(pick.topic, 'percentages');
  assert.equal(pick.card, 'card');
  assert.equal(pick.level, 'easy');
  assert.match(pick.reason, /good place to start/);
});

test(`blocks: up to ${APTITUDE_BLOCK} in a row on a topic, then the weakest OTHER open topic`, () => {
  const t = topics({ percentages: { p: 0.5, status: 'developing' }, averages: { p: 0.1 } });
  assert.equal(chooseNext({ topics: t, asked: asked(['percentages', true], ['percentages', true]), length: 15 }).topic, 'percentages');
  const after3 = chooseNext({ topics: t, asked: asked(['percentages', true], ['percentages', true], ['percentages', true]), length: 15 });
  assert.equal(after3.topic, 'averages');
  assert.equal(after3.card, 'card');
  assert.match(after3.reason, /weakest topic/);
});

test('mastered topics are skipped; ≥ 95 % unconfirmed gets a confirming hard question', () => {
  const t = topics({ percentages: { p: 0.97, status: 'confirming' } });
  const pick = chooseNext({ topics: t, asked: asked(['percentages', true, 'hard']), length: 15 });
  assert.equal(pick.topic, 'percentages');
  assert.equal(pick.level, 'hard');
  assert.match(pick.reason, /lucky streak/);
  const t2 = topics({ percentages: { p: 0.99, status: 'mastered' } });
  assert.notEqual(chooseNext({ topics: t2, asked: asked(['percentages', true, 'hard']), length: 15 }).topic, 'percentages');
});

test('two wrong in a row on a topic: "explain it another way" card and an easier level', () => {
  const t = topics({ 'time-work': { p: 0.3, status: 'not_yet' } });
  const pick = chooseNext({ topics: t, asked: asked(['time-work', false, 'medium'], ['time-work', false, 'medium']), length: 15, focus: 'time-work' });
  assert.equal(pick.card, 'simpler');
  assert.equal(pick.level, 'easy');
  assert.match(pick.reason, /explained another way/);
});

test('ends at the session length, when everything is mastered, or when a focus topic is mastered', () => {
  assert.equal(chooseNext({ topics: topics(), asked: asked(...Array(5).fill(['percentages', true])), length: 5 }).done, true);
  const all = Object.fromEntries(APTITUDE_TOPICS.map((t) => [t.id, { p: 0.99, status: 'mastered' }]));
  assert.equal(chooseNext({ topics: topics(all), asked: [], length: 15 }).why, 'all_mastered');
  assert.equal(chooseNext({ topics: topics({ averages: { p: 0.99, status: 'mastered' } }), asked: [], length: 15, focus: 'averages' }).why, 'focus_mastered');
});

test('easy slip 0.08: one wrong easy answer divides the odds by 0.75 / 0.08 ≈ 9.4 (was 15 with slip 0.05)', () => {
  const p = traceTopic(0.5, [ev(false, 'easy')]).p;
  assert.ok(Math.abs(p / (1 - p) - 0.08 / 0.75) < 1e-12);
  // the report's example: 51 % before, learning step after the previous solution, then a wrong easy answer
  const ex = traceTopic(0.51, [ev(false, 'easy', { learnBefore: true })]).p;
  assert.equal(Math.round(ex * 100), 11);
});

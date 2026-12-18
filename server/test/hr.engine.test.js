// Phase 9 (C): HR engine, pure parts: skill selection, question choice, HR evidence/BKT, feedback, Journey.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectHrSkill, chooseHrQuestion } from '../src/services/hr/session.js';
import { buildHrEvidence, hrSnapshots, practiceStats } from '../src/services/hr/mastery.js';
import { hrFeedback, nextStep, withoutFigures } from '../src/services/hr/feedback.js';
import { buildJourney, CAPTION, CAPTION_WITH_HR } from '../src/services/journey.js';
import { HR, HR_SKILLS, hrKey } from '../src/config/domains.js';
import { traceSkill } from '../src/services/mastery/bkt.js';

const skills = (over = {}) =>
  HR_SKILLS.map((s) => ({ skill: hrKey(s.id), id: s.id, name: s.name, p: HR.prior, confirmed: false, practice: { answers: 0 }, recent: [], asked: 0, exhausted: false, ...(over[s.id] || {}) }));

test('selection, practice only: spread first, unpractised before practised, lowest recent score next, never the same skill twice in a row', () => {
  const s = skills({
    'self-intro': { practice: { answers: 2 }, recent: [80, 90] },
    'strengths-weaknesses': { practice: { answers: 2 }, recent: [30, 40] },
  });
  // every other skill is unpractised -> the first unpractised one in config order
  assert.equal(selectHrSkill({ skills: s, practiceOnly: true }).id, 'motivation');
  const allPractised = s.map((k) => ({ ...k, practice: { answers: 1 }, recent: k.recent.length ? k.recent : [60] }));
  assert.equal(selectHrSkill({ skills: allPractised, practiceOnly: true }).id, 'strengths-weaknesses', 'lowest recent mean');
  assert.equal(selectHrSkill({ skills: allPractised, practiceOnly: true, lastSkill: hrKey('strengths-weaknesses') }).id !== 'strengths-weaknesses', true);
  // a skill already asked this session waits until every skill had one
  const asked = allPractised.map((k) => (k.id === 'strengths-weaknesses' ? { ...k, asked: 1 } : k));
  assert.notEqual(selectHrSkill({ skills: asked, practiceOnly: true }).id, 'strengths-weaknesses');
});

test('selection caps: ≤ 2 per skill, exhausted skills skipped, the last skill allowed when it is the only one left', () => {
  const s = skills().map((k) => ({ ...k, asked: 2 }));
  assert.equal(selectHrSkill({ skills: s, practiceOnly: true }), null);
  const one = s.map((k) => (k.id === 'salary' ? { ...k, asked: 1 } : k));
  assert.equal(selectHrSkill({ skills: one, practiceOnly: true, lastSkill: hrKey('salary') }).id, 'salary');
  const ex = skills().map((k) => (k.id !== 'career-goals' ? { ...k, exhausted: true } : k));
  assert.equal(selectHrSkill({ skills: ex, practiceOnly: true }).id, 'career-goals');
});

test('selection, measured HR: weakest P first; confirmed skills are done', () => {
  const s = skills({ motivation: { p: 0.1 }, 'self-intro': { p: 0.05, confirmed: true } });
  assert.equal(selectHrSkill({ skills: s, practiceOnly: false }).id, 'motivation');
});

test('question choice: personalised first; not asked twice in a session; nothing answered in the last 30 days while others remain', () => {
  const standard = [
    { id: 'motivation-1', skill: 'motivation', text: 'A', checkpoints: [] },
    { id: 'motivation-2', skill: 'motivation', text: 'B', checkpoints: [] },
  ];
  const personalised = [{ id: 'why-role:backend developer', skill: 'motivation', text: 'P', checkpoints: [], template: { id: 'why-role' } }];
  const askedIds = new Set();
  assert.equal(chooseHrQuestion({ skillId: 'motivation', standard, personalised, askedIds, seed: 's' }).id, 'why-role:backend developer');
  askedIds.add('why-role:backend developer');
  const now = Date.now();
  const recent = new Map([['motivation-1', now - 2 * 86400000]]);
  assert.equal(chooseHrQuestion({ skillId: 'motivation', standard, personalised, askedIds, recent, seed: 's' }).id, 'motivation-2');
  // both recent: the one answered longest ago
  recent.set('motivation-2', now - 86400000);
  assert.equal(chooseHrQuestion({ skillId: 'motivation', standard, personalised, askedIds, recent, seed: 's' }).id, 'motivation-1');
  askedIds.add('motivation-1').add('motivation-2');
  assert.equal(chooseHrQuestion({ skillId: 'motivation', standard, personalised, askedIds, recent, seed: 's' }), null);
});

// one HR session with a main answer, its retry and a second main answer on the same skill
const t0 = new Date('2026-12-18T10:00:00Z').getTime();
const at = (m) => new Date(t0 + m * 60000);
const session = {
  _id: 's1',
  createdAt: at(0),
  questions: [
    { index: 0, hrSkill: 'self-intro', kind: 'main', text: 'Tell me about yourself.' },
    { index: 1, hrSkill: 'self-intro', kind: 'retry', parentIndex: 0, text: 'Tell me about yourself.' },
    { index: 2, hrSkill: 'self-intro', kind: 'main', text: 'Walk me through your background.' },
    { index: 3, kind: 'main', text: 'A fixed-interview style HR question without a skill' },
  ],
};
const answers = [
  { _id: 'a0', session: 's1', questionIndex: 0, status: 'answered', score: 40, scoreConfidence: 1, shownAt: at(1), feedbackShownAt: at(3), evaluation: 'e0' },
  { _id: 'a1', session: 's1', questionIndex: 1, status: 'answered', score: 90, scoreConfidence: 1, shownAt: at(4), feedbackShownAt: at(6), evaluation: 'e1' },
  { _id: 'a2', session: 's1', questionIndex: 2, status: 'answered', score: 95, scoreConfidence: 1, shownAt: at(8), feedbackShownAt: at(9), evaluation: 'e2' },
  { _id: 'a3', session: 's1', questionIndex: 3, status: 'answered', score: 99, scoreConfidence: 1, shownAt: at(10), evaluation: 'e3' },
];

test('HR evidence, practice only (D5): weight 0 and no learning, so P stays at the prior; practice numbers from main answers', () => {
  const ev = buildHrEvidence({ sessions: [session], answers, practiceOnly: true, reliability: { reliability: 0, maxOddsFactor: 3 } }).get(hrKey('self-intro'));
  assert.equal(ev.length, 3, 'the question without an HR skill is not HR evidence (D8)');
  assert.ok(ev.every((e) => e.weight === 0 && !e.learnBefore));
  assert.equal(traceSkill(HR.prior, ev).p, HR.prior);
  assert.deepEqual(practiceStats(ev), { answers: 2, mean: 68, last: 95, best: 95 });
  const [doc] = hrSnapshots('u1', { sessions: [session], answers, practiceOnly: true });
  assert.equal(doc.domain, 'hr');
  assert.equal(doc.practiceOnly, true);
  assert.equal(doc.p, HR.prior);
  assert.equal(doc.status, 'not_yet');
});

test('HR evidence, measured: retry at half weight with the hinted guess; feedback / card learning; one answer moves the odds by at most ×3', () => {
  const rel = { reliability: 0.5, maxOddsFactor: 3 };
  const cardViews = [{ skill: hrKey('self-intro'), closedAt: at(7) }];
  const ev = buildHrEvidence({ sessions: [session], answers, cardViews, practiceOnly: false, reliability: rel }).get(hrKey('self-intro'));
  assert.equal(ev[0].weight, 0.5);
  assert.equal(ev[1].weight, 0.25);
  assert.equal(ev[1].hinted, true);
  assert.equal(ev[1].learnBefore, false, 'no learning step before a retry');
  assert.equal(ev[2].learnBefore, Math.max(HR.learnAfterFeedback, HR.learnAfterCard));
  const { steps } = traceSkill(HR.prior, ev);
  for (const s of steps) {
    const before = s.pBefore / (1 - s.pBefore);
    const after = s.pAfter / (1 - s.pAfter);
    assert.ok(after / before <= 3 + 1e-9 && before / after <= 3 + 1e-9, `odds factor ${after / before}`);
  }
});

test('feedback: checkpoints listed, one next step as an instruction, AI lines without salary figures or first-person stories', () => {
  const fb = hrFeedback({
    keyPoints: [
      { id: 'c1', text: 'Names a real weakness', label: 'covered' },
      { id: 'c2', text: 'Gives a concrete example', label: 'missing' },
    ],
    dimensions: { specificity: { value: 1 }, relevance: { value: 3 }, structure: { value: 3 }, authenticity: { value: 3 }, length: { value: 1, words: 120, band: [80, 220] } },
    genericSpans: [{ start: 0, end: 5 }],
    ai: { strengths: ['I led the team and we won.', 'Clear opening sentence.'], improvements: ['Mention the 6 lakh per annum offer.', 'Add the outcome.'] },
  });
  assert.deepEqual(fb.strengths, ['You did this: names a real weakness.', 'Clear opening sentence.']);
  assert.ok(fb.improvements.includes('Not in your answer yet: gives a concrete example.'));
  assert.ok(fb.improvements.some((l) => /memorised/.test(l)));
  assert.ok(fb.improvements.includes('Add the outcome.'));
  assert.ok(!fb.improvements.some((l) => /lakh/.test(l)));
  assert.match(fb.nextStep, /^Add one real example/);
  assert.match(nextStep({ length: { value: 0.3, words: 20, band: [80, 220] } }), /^Say more/);
  assert.match(nextStep({ length: { value: 0.3, words: 700, band: [80, 220] } }), /^Make it shorter/);
  assert.equal(withoutFigures('Good structure. You asked for Rs 50,000 a month. Keep it.'), 'Good structure. Keep it.');
});

const snap = (skill, p, extra = {}) => ({ skill, name: skill, domain: 'technical', prior: 0.3, p, evidence: [], answers: 1, status: 'developing', ...extra });
const techAnalysis = { results: [{ jdSkill: 'SQL', canonical: 'sql', importance: 'required', status: 'matched' }] };

test('Journey: HR closed -> "coming soon"; practice only -> shown with practice numbers, never counted; measured -> counted equally (D10)', () => {
  const snapshots = [snap('sql', 0.6), { ...snap(hrKey('self-intro'), 0.3), domain: 'hr', practiceOnly: true, practice: { answers: 2, mean: 70, last: 75, best: 75 } }];
  const closed = buildJourney({ userId: 'u', analysis: techAnalysis, snapshots, aptitudeEnabled: false, hrEnabled: false });
  assert.equal(closed.rounds.find((r) => r.id === 'hr').status, 'coming_soon');

  const po = buildJourney({ userId: 'u', analysis: techAnalysis, snapshots, aptitudeEnabled: false, hrEnabled: true, hrPracticeOnly: true });
  const hrRound = po.rounds.find((r) => r.id === 'hr');
  assert.equal(hrRound.status, 'practice_only');
  assert.deepEqual(hrRound.summary, { practiceOnly: true, practised: 1, total: 8, answers: 2, meanScore: 70 });
  assert.equal(hrRound.note, 'Practice only, not counted in readiness.');
  assert.deepEqual(po.readiness.counted, ['technical']);
  assert.equal(po.readiness.caption, CAPTION);
  assert.match(po.readiness.notCounted, /HR is practice only/);
  assert.ok(!po.practiseNext.some((k) => k.domain === 'hr'), 'no P to rank HR skills by');

  const measured = buildJourney({ userId: 'u', analysis: techAnalysis, snapshots: [snap('sql', 0.6), { ...snap(hrKey('self-intro'), 0.5), domain: 'hr' }], aptitudeEnabled: false, hrEnabled: true, hrPracticeOnly: false });
  assert.deepEqual(measured.readiness.counted.sort(), ['hr', 'technical']);
  assert.equal(measured.readiness.caption, CAPTION_WITH_HR);
  const tech = measured.rounds.find((r) => r.id === 'technical').summary.value;
  const hr = measured.rounds.find((r) => r.id === 'hr').summary.value;
  assert.ok(Math.abs(measured.readiness.value - (tech + hr) / 2) < 1e-9, 'equal weights');
});

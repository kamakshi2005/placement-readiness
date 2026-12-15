import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidence, priorFor } from '../src/services/mastery/evidence.js';
// the parts below are tested at full trust; reliability + cap have their own test (Phase 7)
const FULL = { reliability: 1, maxOddsFactor: Infinity };
import { canonicalSkill } from '../src/services/skillNames.js';

const t = (min) => new Date(Date.UTC(2026, 10, 1, 10, min));
const session = (id, start, viewed, questions) => ({ _id: id, createdAt: t(start), resultsViewedAt: viewed == null ? null : t(viewed), questions });
const q = (index, skills, text = `q${index}`, category = 'technical') => ({ index, skills, text, category });
const ans = (sessionId, questionIndex, score, extra = {}) => ({
  _id: `${sessionId}-${questionIndex}`, session: sessionId, questionIndex, status: 'answered', score, scoreConfidence: 1, evaluation: 'e', ...extra,
});

test('skill names are canonicalised: Node / NodeJS / Node.js / node js are ONE skill', () => {
  assert.equal(canonicalSkill('Node'), 'node.js');
  assert.equal(canonicalSkill('NodeJS'), 'node.js');
  assert.equal(canonicalSkill(' Node.JS '), 'node.js');
  assert.equal(canonicalSkill('node js'), 'node.js');
  const ev = buildEvidence({ reliability: FULL,
    sessions: [session('s1', 0, null, [q(0, ['Node']), q(1, ['NodeJS']), q(2, ['Node.js'])])],
    answers: [ans('s1', 0, 70), ans('s1', 1, 80), ans('s1', 2, 90)],
  });
  assert.deepEqual([...ev.keys()], ['node.js']);
  assert.equal(ev.get('node.js').evidence.length, 3);
});

test('weights: confidence × ½ for 2-skill questions × ½ for skipped; not-reached and HR ignored', () => {
  const ev = buildEvidence({ reliability: FULL,
    sessions: [session('s1', 0, null, [q(0, ['Docker']), q(1, ['Docker', 'Git'], 'project q', 'project'), q(2, ['Docker']), q(3, ['Docker']), q(4, [], 'hr q', 'hr')])],
    answers: [
      ans('s1', 0, 80, { scoreConfidence: 0.8 }),
      ans('s1', 1, 60),
      ans('s1', 2, 0, { status: 'skipped' }),
      ans('s1', 3, 0, { status: 'not_reached' }),
      ans('s1', 4, 90),
    ],
  });
  const d = ev.get('docker').evidence;
  assert.deepEqual(d.map((e) => e.weight), [0.8, 0.5, 0.5]);
  assert.equal(d[2].score, 0);
  assert.equal(ev.get('git').evidence[0].weight, 0.5);
  assert.equal(ev.size, 2); // HR added nothing
});

test('unscored answers (no evaluation yet) are not evidence', () => {
  const ev = buildEvidence({ reliability: FULL, sessions: [session('s1', 0, null, [q(0, ['Docker'])])], answers: [ans('s1', 0, 80, { evaluation: undefined })] });
  assert.equal(ev.size, 0);
});

test('learning only between interviews, and only if the earlier results were viewed first', () => {
  const ev = buildEvidence({ reliability: FULL,
    sessions: [
      session('s1', 0, 30, [q(0, ['Docker']), q(1, ['Docker'])]), // results viewed at minute 30
      session('s2', 60, null, [q(0, ['Docker'])]), // started after -> learning
      session('s3', 90, null, [q(0, ['Docker'])]), // s2 results never viewed -> no learning
    ],
    answers: [ans('s1', 0, 40), ans('s1', 1, 40), ans('s2', 0, 70), ans('s3', 0, 80)],
  });
  assert.deepEqual(ev.get('docker').evidence.map((e) => e.learnBefore), [false, false, true, false]);
});

test('near-duplicate of an already-seen question gets ½ weight; unseen duplicates do not', () => {
  const same = (a, b) => a.replace(/\W/g, '').toLowerCase() === b.replace(/\W/g, '').toLowerCase();
  const text = 'How does Node.js handle I/O on one thread?';
  const ev = buildEvidence({ reliability: FULL,
    sessions: [
      session('s1', 0, null, [q(0, ['Node.js'], text)]), // results NOT viewed
      session('s2', 60, 80, [q(0, ['Node.js'], text)]), // same question, s1 never seen -> full weight
      session('s3', 120, null, [q(0, ['Node.js'], 'how does node.js handle i/o on one thread')]), // seen in s2 -> ½
    ],
    answers: [ans('s1', 0, 50), ans('s2', 0, 60, { shownAt: t(61) }), ans('s3', 0, 90, { shownAt: t(121) })],
    isNearDuplicate: same,
  });
  assert.deepEqual(ev.get('node.js').evidence.map((e) => e.weightParts.repeat), [1, 1, 0.5]);
});

test('model answer opened earlier also counts as "seen"', () => {
  const ev = buildEvidence({ reliability: FULL,
    sessions: [session('s1', 0, null, [q(0, ['Git'], 'same')]), session('s2', 60, null, [q(0, ['Git'], 'same')])],
    answers: [ans('s1', 0, 50, { referenceShownAt: t(20) }), ans('s2', 0, 90, { shownAt: t(61) })],
    isNearDuplicate: (a, b) => a === b,
  });
  assert.deepEqual(ev.get('git').evidence.map((e) => e.weightParts.repeat), [1, 0.5]);
});

test('prior from the most recent analysis that lists the skill (canonical match), else unknown', () => {
  const analyses = [
    { _id: 'old', createdAt: t(0), results: [{ jdSkill: 'NodeJS', status: 'missing' }] },
    { _id: 'new', createdAt: t(50), results: [{ jdSkill: 'Node', canonical: 'node.js', status: 'matched' }] },
  ];
  assert.deepEqual(priorFor('node.js', analyses), { prior: 0.6, source: 'matched', analysis: 'new', name: 'Node' });
  assert.deepEqual(priorFor('kubernetes', analyses), { prior: 0.3, source: 'unknown' });
});

test('a near-identical question on a DIFFERENT skill is not treated as a repeat', () => {
  const ev = buildEvidence({ reliability: FULL,
    sessions: [session('s1', 0, 10, [q(0, ['Docker'], 'same text')]), session('s2', 60, null, [q(0, ['Git'], 'same text')])],
    answers: [ans('s1', 0, 50), ans('s2', 0, 90, { shownAt: t(61) })],
    isNearDuplicate: (a, b) => a === b,
  });
  assert.equal(ev.get('git').evidence[0].weightParts.repeat, 1);
});

test('Phase 3: evidence carries the difficulty level; practice feedback gives per-question learning', async () => {
  const { ADAPTIVE } = await import('../src/config/adaptive.js');
  const qL = (index, skills, difficulty, text) => ({ index, skills, text: text || `q${index}`, category: 'technical', difficulty });
  const ev = buildEvidence({ reliability: FULL,
    sessions: [session('p1', 0, null, [qL(0, ['Docker'], 'easy'), qL(1, ['Git'], 'medium'), qL(2, ['Docker'], 'hard')])],
    answers: [
      ans('p1', 0, 40, { shownAt: t(1), feedbackShownAt: t(3) }),
      ans('p1', 1, 70, { shownAt: t(4), feedbackShownAt: t(6) }),
      ans('p1', 2, 85, { shownAt: t(7), feedbackShownAt: t(9) }),
    ],
  });
  const d = ev.get('docker').evidence;
  assert.deepEqual(d.map((e) => e.level), ['easy', 'hard']);
  assert.deepEqual(d.map((e) => e.learnBefore), [false, ADAPTIVE.learnPerQuestion]);
});

test('Phase 3: without shown feedback (assessment) there is no learning inside the session', () => {
  const ev = buildEvidence({ reliability: FULL,
    sessions: [session('a1', 0, null, [q(0, ['Docker']), q(1, ['Git']), q(2, ['Docker'])])],
    answers: [ans('a1', 0, 40, { shownAt: t(1) }), ans('a1', 1, 70, { shownAt: t(4) }), ans('a1', 2, 85, { shownAt: t(7) })],
  });
  assert.deepEqual(ev.get('docker').evidence.map((e) => e.learnBefore), [false, false]);
});

test('regression: a SkillMastery snapshot accepts practice evidence (numeric learnBefore, level)', async () => {
  const { default: SkillMastery } = await import('../src/models/SkillMastery.js');
  const doc = new SkillMastery({
    user: '6b0000000000000000000000',
    skill: 'docker',
    p: 0.5,
    evidence: [
      { score: 80, weight: 1, learnBefore: false, level: 'easy' },
      { score: 90, weight: 1, learnBefore: 0.05, level: 'hard' },
      { score: 70, weight: 1, learnBefore: true },
    ],
  });
  assert.equal(doc.validateSync(), undefined);
  assert.deepEqual(doc.evidence.map((e) => e.learnBefore), [false, 0.05, true]);
});

test('Phase 7: technical evidence is weighted by its reliability and capped at × / ÷ maxOddsFactor', async () => {
  const { traceSkill, bayesUpdate, likelihoods, levelParams } = await import('../src/services/mastery/bkt.js');
  const { reliabilityFor } = await import('../src/config/reliability.js');
  const tech = reliabilityFor('technical');
  const ev = buildEvidence({ sessions: [session('s1', 0, null, [{ ...q(0, ['JavaScript']), difficulty: 'medium' }])], answers: [ans('s1', 0, 98)] })
    .get('javascript').evidence;
  assert.equal(ev[0].weight, tech.reliability);
  assert.equal(ev[0].weightParts.reliability, tech.reliability);
  assert.equal(ev[0].cap, tech.maxOddsFactor);
  // the live case: 9 % prior, a medium answer scored 98 — before Phase 7 9 % -> 74 %
  const before = bayesUpdate(0.09, likelihoods(98, levelParams('medium')), 1);
  assert.ok(before > 0.7, `full trust: ${before}`);
  const now = traceSkill(0.09, ev).p;
  const odds = (p) => p / (1 - p);
  assert.ok(odds(now) / odds(0.09) <= tech.maxOddsFactor + 1e-9, `odds moved ×${odds(now) / odds(0.09)}`);
  assert.ok(now < 0.4, `capped: ${now}`);
  // the cap is monotone: a higher score never gives a lower result, and the very top ties
  const at = (s) => bayesUpdate(0.3, likelihoods(s, levelParams('medium')), 1, 6);
  for (let s = 2; s <= 98; s += 2) assert.ok(at(s) >= at(s - 2) - 1e-12, `score ${s}`);
  assert.equal(at(98), at(96));
  // and symmetric for a very low score: ÷ 6 at most
  assert.ok(odds(bayesUpdate(0.5, likelihoods(0, levelParams('medium')), 1, 6)) >= 1 / 6 - 1e-9);
});

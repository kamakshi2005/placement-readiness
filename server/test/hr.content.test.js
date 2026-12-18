// Phase 9 (A): HR guide cards, question set and templates — structure, no salary figures, approvals by hash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HR_SKILLS } from '../src/config/domains.js';
import { loadHrContent, cardProblems, questionProblems, salaryFigures, contentHash, isApproved, hrContentApproved, hrCardView } from '../src/services/hr/content.js';
import { personalisedQuestions, cleanName } from '../src/services/hr/templates.js';

const content = loadHrContent();

test('all 8 HR cards pass the code checks (structure, fictional examples, honesty rule, length, no URLs, no salary figures)', () => {
  assert.equal(content.cards.size, 8);
  for (const s of HR_SKILLS) assert.deepEqual(cardProblems(content.cards.get(s.id), s), [], s.id);
});

test('the question set and templates pass the code checks', () => {
  assert.deepEqual(questionProblems(content.questions), []);
  assert.ok(content.questions.questions.length >= 36);
  assert.ok(content.questions.templates.length >= 6);
});

test('salary figures are caught; ordinary numbers are not', () => {
  for (const bad of ['I expect 4 LPA.', 'Rs 30000 per month is fine.', 'Around ₹5,00,000.', 'My package of 6 is fine.', 'a 30k stipend', 'The CTC is 7 lakhs.', 'They offered twenty thousand.'])
    assert.ok(salaryFigures(bad).length, bad);
  for (const ok of ['a six-week internship', 'about two thousand items', 'the advertised package', 'Do you have any other offers?', 'In the first one or two years I want to learn.'])
    assert.equal(salaryFigures(ok).length, 0, ok);
});

test('the checks reject a card with a salary figure, a URL or an unlabelled example', () => {
  const s = HR_SKILLS.find((x) => x.id === 'salary');
  const c = structuredClone(content.cards.get('salary'));
  c.good.answer = c.good.answer.replace('within the range you\'ve advertised', 'at around 4 LPA');
  assert.match(cardProblems(c, s).join(' '), /salary figure/);
  const d = structuredClone(content.cards.get('salary'));
  d.simpler.text += ' See https://example.com.';
  d.good.student = 'Nikhil, a final-year student';
  const p = cardProblems(d, s).join(' ');
  assert.match(p, /URL/);
  assert.match(p, /fictional/);
});

test('career-goals card: service agreements without legal advice (read it, ask the placement cell)', () => {
  const c = content.cards.get('career-goals');
  const bond = c.practical.find((p) => /service agreement/i.test(p.question));
  assert.match(bond.how, /read the agreement carefully and ask your placement cell before signing/);
  assert.doesNotMatch(JSON.stringify(c), /legally|enforceable|court|lawyer|not binding/i);
});

test('approval = hash of the student-visible text; any edit unapproves; the round opens only when everything is approved', () => {
  const c = structuredClone(content.cards.get('self-intro'));
  assert.equal(isApproved(c), false, 'starts as needs review');
  c.review = { status: 'approved', approvedAt: '2026-12-19T00:00:00.000Z', hash: contentHash(c), note: 'Read by Kamakshi' };
  assert.equal(isApproved(c), true);
  c.mistakes[0] += ' Edited.';
  assert.equal(isApproved(c), false);
  assert.equal(hrContentApproved(content), HR_SKILLS.every((s) => isApproved(content.cards.get(s.id))) && isApproved(content.questions));
  const all = { cards: new Map([...content.cards].map(([k, v]) => [k, { ...v, review: { status: 'approved', approvedAt: 'x', hash: contentHash(v) } }])), questions: { ...content.questions, review: { status: 'approved', hash: contentHash(content.questions) } } };
  assert.equal(hrContentApproved(all), true);
  assert.equal(hrCardView('salary').review, undefined, 'review internals are not sent');
});

test('templates: personalised from the analysis; awkward names read correctly; missing skills -> career-goals only (D1)', () => {
  const analysis = {
    jdTitle: 'Backend Developer',
    results: [
      { jdSkill: 'REST API', status: 'matched', importance: 'required' },
      { jdSkill: 'C++', status: 'partial', importance: 'nice' },
      { jdSkill: 'CI/CD', status: 'missing', importance: 'required' },
      { jdSkill: 'Kafka', status: 'missing', importance: 'nice' },
    ],
  };
  const qs = personalisedQuestions(analysis, { company: 'Acme Labs' });
  const texts = qs.map((q) => q.text);
  assert.ok(texts.includes('Tell me about a project where you used REST API. What was your part in it?'));
  assert.ok(texts.includes('Tell me about a project where you used C++. What was your part in it?'));
  assert.ok(texts.includes('Why do you want to join Acme Labs?'));
  assert.ok(texts.includes('Why do you want to work in this Backend Developer role?'));
  const missing = qs.filter((q) => q.template.from === 'missing_skill');
  assert.deepEqual(missing.map((q) => [q.skill, q.template.value]), [['career-goals', 'CI/CD']], 'required missing skills only, career-goals only');
  for (const q of qs) {
    assert.doesNotMatch(`${q.text} ${q.checkpoints.join(' ')}`, /\{\w+\}/, 'no unfilled placeholder');
    assert.doesNotMatch(q.text, /\ba (?=[AEIOU])/, 'no "a" before a vowel name');
  }
  assert.equal(personalisedQuestions(null).length, 0, 'no analysis -> no personalised questions');
  assert.equal(personalisedQuestions({ results: [] }, { company: '' }).length, 0);
  assert.equal(cleanName('  <b>Acme</b>  '), 'bAcme/b', 'tags lose their brackets (React escapes the rest anyway)');
  assert.equal(cleanName('x'), '', 'too short');
  assert.equal(cleanName('A'.repeat(100)).length, 60);
});

// Phase 9 (C): HR practice through the real API and job queue. The scorer is replaced by a fake (prompt hr1 itself
// is tested by replay in hr.scoring.test.js), so no AI call is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, stopTestApp, student, admin, makeAnalysis } from './helpers/testApp.js';
import { drain } from '../src/services/jobs/queue.js';
import { setHrScorerForTests } from '../src/services/hr/session.js';
import Answer from '../src/models/Answer.js';
import LessonView from '../src/models/LessonView.js';
import SkillMastery from '../src/models/SkillMastery.js';
import InterviewSession from '../src/models/InterviewSession.js';

let app;
const seen = []; // answers the scorer received
before(async () => {
  app = await startTestApp();
  setHrScorerForTests(async ({ checkpoints, answer, band }) => {
    seen.push(answer);
    const good = answer.length > 60;
    const v = good ? 3 : 1;
    const dim = (x) => ({ value: x, min: x, max: x });
    return {
      method: 'llm',
      rubric: 'hr1',
      keyPointsUsed: checkpoints,
      runs: [],
      keyPoints: checkpoints.map((k, i) => ({ ...k, label: i === 0 || good ? 'covered' : 'missing', votes: { covered: 2, partial: 0, missing: 0 }, unresolved: false, evidence: [] })),
      genericSpans: [],
      concernSpans: [],
      dimensions: { specificity: dim(v), relevance: dim(3), structure: dim(v), authenticity: dim(3), length: { value: 1, min: 1, max: 1, words: 100, band } },
      score: good ? 82 : 41,
      scoreMin: good ? 80 : 39,
      scoreMax: good ? 84 : 43,
      uncertain: false,
      uncertainReasons: [],
      confidence: { value: 0.95, abSpread: 4, kpDisagreementAB: 0, thirdRun: false },
      manipulationFlags: [],
      scriptSimilarity: 0.8,
      scriptHint: false,
      quoteStats: { returned: 0, verified: 0, fuzzy: 0, dropped: 0 },
      feedback: { ai: { strengths: ['Clear opening.'], improvements: ['Add the outcome.'] } },
      config: { promptVersion: 'hr1' },
    };
  });
});
after(async () => {
  setHrScorerForTests(null);
  delete process.env.HR_ALLOW_DRAFT;
  await stopTestApp();
});

const current = async (c, id) => (await c.get(`/api/interviews/${id}/current`)).body;
const post = async (c, url, body) => {
  const r = await c.post(url).send(body);
  assert.equal(r.status, 200, r.text);
  await drain();
};

test('the HR round stays closed until all cards and the question set are approved', async () => {
  delete process.env.HR_ALLOW_DRAFT;
  const { c } = await student(app);
  const r = await c.post('/api/interviews').send({ mode: 'hr' });
  assert.equal(r.status, 403);
  assert.match(r.body.message, /reviewed/);
  const j = (await c.get('/api/journey')).body;
  assert.equal(j.rounds.find((x) => x.id === 'hr').status, 'coming_soon');
});

test('HR practice: card first, redacted answer, feedback with a next step, then "Try again using the feedback"; practice only', async () => {
  process.env.HR_ALLOW_DRAFT = '1';
  const { c, user } = await student(app, { name: 'Riya Fictional' });
  await makeAnalysis(user._id);
  const r = await c.post('/api/interviews').send({ mode: 'hr', length: 5, company: 'Acme Labs' });
  assert.equal(r.status, 201, r.text);
  const id = r.body.session._id;
  await drain();

  // 1. the guide card of the first skill (never seen before: not a refresher), no question sent yet
  let cur = await current(c, id);
  assert.equal(cur.lesson.kind, 'hr_card');
  assert.equal(cur.lesson.refresher, false);
  assert.equal(cur.lesson.draft, true, 'cards are drafts until approved');
  assert.ok(cur.lesson.card.structure && !cur.lesson.card.review);
  assert.equal(cur.question, undefined);
  const cardSkill = cur.lesson.skill;
  await post(c, `/api/interviews/${id}/lesson`, { action: 'continue' });

  // 2. a question on that skill, untimed, without checkpoints
  cur = await current(c, id);
  const q = cur.question;
  assert.equal(q.category, 'hr');
  assert.equal(`hr:${q.hrSkill}`, cardSkill);
  assert.equal(q.untimed, true);
  assert.equal(q.number, 1);
  assert.equal(q.mainTotal, 5);
  assert.equal(JSON.stringify(cur).includes('checkpoints'), false);
  assert.equal(cur.adaptive.domain, 'hr');
  assert.equal(cur.adaptive.practiceOnly, true);

  // 3. answer with personal details: stored and scored redacted
  const text = 'I am Riya Fictional, reach me at riya@example.test. In my final-year project I built the attendance app and cut the manual work.';
  await post(c, `/api/interviews/${id}/answer`, { index: q.index, text });
  const stored = await Answer.findOne({ session: id, questionIndex: q.index }).lean();
  assert.equal(stored.text.includes('riya@example.test'), false);
  assert.equal(stored.text.includes('Riya'), false);
  assert.equal(seen.at(-1), stored.text, 'the scorer sees the redacted text');
  assert.equal(stored.hrSkill, q.hrSkill);

  // 4. feedback is shown together with the offer (feedback first, D6)
  cur = await current(c, id);
  assert.equal(cur.retryOffer.feedbackFirst, true);
  assert.equal(cur.lastResult.cards.length, 1);
  const ev = cur.lastResult.cards[0].evaluation;
  assert.equal(ev.rubric, 'hr1');
  assert.match(ev.nextStep, /\w/);
  assert.ok(ev.feedback.strengths.some((l) => l.startsWith('You did this:')));
  assert.ok(ev.dimensions.specificity);
  const mc = cur.lastResult.masteryChange[0];
  assert.equal(mc.practiceOnly, true);
  assert.equal(mc.before, mc.after, 'practice only: P does not move');
  assert.equal(cur.retryOffer.hint, ev.nextStep);

  // 5. second attempt: same question, the next step as its hint, the first answer shown, same number
  await post(c, `/api/interviews/${id}/retry`, { accept: true });
  cur = await current(c, id);
  assert.equal(cur.question.kind, 'retry');
  assert.equal(cur.question.text, q.text);
  assert.equal(cur.question.hint, ev.nextStep);
  assert.equal(cur.question.firstAnswer, stored.text);
  assert.equal(cur.question.number, 1);
  await post(c, `/api/interviews/${id}/answer`, { index: cur.question.index, text: `${text} The result: teachers saved ten minutes a class, and I learned to test with real users first.` });

  // 6. both attempts' feedback; no offer after a retry; the next skill's card comes next
  cur = await current(c, id);
  assert.equal(cur.retryOffer, undefined);
  assert.equal(cur.lastResult.cards.length, 2);
  assert.deepEqual(cur.lastResult.cards.map((x) => x.kind), ['main', 'retry']);
  assert.equal(cur.lesson.kind, 'hr_card');
  assert.notEqual(cur.lesson.skill, cardSkill, 'not the same skill twice in a row');

  // 7. HR snapshot: practice only, P at the prior, practice numbers from the MAIN answer only
  const snap = await SkillMastery.findOne({ user: user._id, skill: cardSkill }).lean();
  assert.equal(snap.domain, 'hr');
  assert.equal(snap.practiceOnly, true);
  assert.equal(snap.p, 0.3);
  assert.equal(snap.practice.answers, 1);
  assert.equal(snap.answers, 2);
  assert.equal(await SkillMastery.countDocuments({ user: user._id, domain: 'technical', skill: /^hr:/ }), 0);

  // 8. Journey: HR shown as practice only, not counted
  const j = (await c.get('/api/journey')).body;
  const hrRound = j.rounds.find((x) => x.id === 'hr');
  assert.equal(hrRound.status, 'practice_only');
  assert.equal(hrRound.summary.practised, 1);
  assert.equal(j.readiness.counted.includes('hr'), false);

  // 9. abandon: remaining work is closed without the technical scorer
  const ab = await c.post(`/api/interviews/${id}/abandon`).send({});
  assert.equal(ab.status, 200, ab.text);
  await drain();
});

test('declining the second attempt moves on; a card seen before is offered as a refresher and can be skipped', async () => {
  process.env.HR_ALLOW_DRAFT = '1';
  const { c, user } = await student(app);
  let id = (await c.post('/api/interviews').send({ mode: 'hr', length: 5, timed: true })).body.session._id;
  await drain();
  let cur = await current(c, id);
  const firstSkill = cur.lesson.skill;
  await post(c, `/api/interviews/${id}/lesson`, { action: 'continue' });
  cur = await current(c, id);
  assert.equal(cur.question.untimed, undefined, 'timed session: the clock is shown');
  assert.equal(cur.question.timeLimitSec, 180);
  await post(c, `/api/interviews/${id}/answer`, { index: cur.question.index, text: 'A short answer about myself and my studies.' });
  await post(c, `/api/interviews/${id}/retry`, { accept: false });
  cur = await current(c, id);
  assert.equal(cur.retryOffer, undefined);
  assert.equal(cur.lesson.kind, 'hr_card', 'next skill');
  const secondSkill = cur.lesson.skill;
  assert.notEqual(secondSkill, firstSkill);
  await post(c, `/api/interviews/${id}/lesson`, { action: 'continue' }); // read, then leave without answering
  await c.post(`/api/interviews/${id}/abandon`).send({});
  await drain();

  // new session: the unpractised second skill comes first, and its card (seen before) is a refresher now
  id = (await c.post('/api/interviews').send({ mode: 'hr' })).body.session._id;
  await drain();
  cur = await current(c, id);
  assert.equal(cur.lesson.skill, secondSkill);
  assert.equal(cur.lesson.refresher, true);
  await post(c, `/api/interviews/${id}/lesson`, { action: 'skip' });
  const views = await LessonView.find({ user: user._id, skill: secondSkill }).sort({ createdAt: 1 }).lean();
  assert.deepEqual(views.map((v) => [v.action, v.learn]), [['continue', true], ['skip', false]]);
  assert.ok(views[0].cardHash);
  cur = await current(c, id);
  assert.equal(`hr:${cur.question.hrSkill}`, secondSkill, 'the question follows its card');
  await c.post(`/api/interviews/${id}/abandon`).send({});
  await drain();
  const s = await InterviewSession.findById(id).lean();
  assert.equal(s.status, 'abandoned');
});

test('delete my data removes HR sessions, answers and card views', async () => {
  process.env.HR_ALLOW_DRAFT = '1';
  const { c, user } = await student(app);
  const id = (await c.post('/api/interviews').send({ mode: 'hr' })).body.session._id;
  await drain();
  await post(c, `/api/interviews/${id}/lesson`, { action: 'continue' });
  const r = await c.delete('/api/auth/me/data').send({ confirm: 'DELETE' });
  assert.equal(r.status, 200, r.text);
  assert.equal(await InterviewSession.countDocuments({ user: user._id }), 0);
  assert.equal(await LessonView.countDocuments({ user: user._id }), 0);
});

test('/api/hr: status, a guide opened from History (a view without learning), admin counts without answer texts', async () => {
  delete process.env.HR_ALLOW_DRAFT;
  const { c, user } = await student(app);
  let st = (await c.get('/api/hr/status')).body;
  assert.equal(st.open, false);
  assert.equal(st.practiceOnly, true);
  assert.equal(st.skills.length, 8);
  assert.equal((await c.get('/api/hr/cards/self-intro')).status, 403, 'closed round: no cards');

  process.env.HR_ALLOW_DRAFT = '1';
  st = (await c.get('/api/hr/status')).body;
  assert.equal(st.open, true);
  const card = await c.get('/api/hr/cards/self-intro');
  assert.equal(card.status, 200, card.text);
  assert.equal(card.body.draft, true);
  assert.ok(card.body.name && card.body.card);
  const v = await LessonView.findOne({ user: user._id, kind: 'hr_card' }).lean();
  assert.equal(v.cardId, 'self-intro');
  assert.equal(v.learn, false);
  assert.equal((await c.get('/api/hr/cards/nope')).status, 404);

  assert.equal((await c.get('/api/hr/admin')).status, 403, 'students cannot see admin counts');
  const id = (await c.post('/api/interviews').send({ mode: 'hr' })).body.session._id;
  await drain();
  await post(c, `/api/interviews/${id}/lesson`, { action: 'continue' });
  const q = (await current(c, id)).question;
  await post(c, `/api/interviews/${id}/answer`, { index: q.index, text: 'A distinctive fictional answer text that must never appear on the admin page.' });
  const { c: a } = await admin(app);
  const r = await a.get('/api/hr/admin');
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.questions.some((x) => x.answers >= 1 && x.mean != null));
  assert.doesNotMatch(r.text, /distinctive fictional answer/);
  assert.match(r.body.eval.result, /FAIL/);
});

test('demo HR sample: one finished session with stored evaluations, practice-only summary, cards count as seen (no AI)', async () => {
  process.env.HR_ALLOW_DRAFT = '1';
  const { seedDemoHr } = await import('../src/services/hr/demoHr.js');
  const { c, user } = await student(app);
  const s = await seedDemoHr(user._id);
  assert.ok(s, 'demo/hr.json exists');
  const answers = await Answer.find({ session: s._id }).sort({ questionIndex: 1 }).lean();
  assert.deepEqual(answers.map((a) => a.score), [100, 30]);
  const res = await c.get(`/api/interviews/${s._id}/results`);
  assert.equal(res.status, 200, res.text);
  const it = res.body.items[1];
  assert.ok(it.evaluation.nextStep);
  assert.ok(it.evaluation.dimensions.specificity);
  const hr = (await c.get('/api/journey')).body.rounds.find((r) => r.id === 'hr');
  assert.equal(hr.status, 'practice_only');
  assert.equal(hr.summary.practised, 2);
  const snap = await SkillMastery.findOne({ user: user._id, skill: 'hr:self-intro' }).lean();
  assert.equal(snap.practice.answers, 1);
  // the next session moves on to a skill not yet practised: its card is new, not a refresher
  const id = (await c.post('/api/interviews').send({ mode: 'hr' })).body.session._id;
  await drain();
  const cur = await current(c, id);
  assert.equal(cur.lesson?.kind, 'hr_card');
  assert.ok(!['self-intro', 'strengths-weaknesses'].includes(cur.lesson.cardId ?? cur.lesson.skill?.replace('hr:', '')));
  assert.equal(cur.lesson.refresher, false);
});

// Phase 6 API tests: interview flows through the job queue (fixed + adaptive), timer expiry, abandon, demo
// limits. Answers are skipped or empty, so no AI call is needed (they score 0 by rule); AI scoring itself is
// covered by the replay tests (scorer.replay.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestApp, stopTestApp, student, makeAnalysis, makeItems } from './helpers/testApp.js';
import { drain } from '../src/services/jobs/queue.js';
import InterviewSession from '../src/models/InterviewSession.js';
import Answer from '../src/models/Answer.js';
import Job from '../src/models/Job.js';
import Item from '../src/models/Item.js';
import User from '../src/models/User.js';
import { copySeedTo, cleanupDemoUsers } from '../src/services/demo.js';

let app;
before(async () => {
  app = await startTestApp();
  await makeItems(['docker', 'sql'], 3);
});
after(stopTestApp);

/** A fixed interview created directly (question writing needs the AI) */
async function fixedSession(userId, analysisId, n = 2) {
  return InterviewSession.create({
    user: userId,
    analysis: analysisId,
    phase: 'baseline',
    mode: 'gap',
    preset: 'standard',
    attemptNumber: 1,
    questions: Array.from({ length: n }, (_, i) => ({
      index: i,
      category: 'technical',
      skills: ['Docker'],
      canonicalSkills: ['docker'],
      skillSource: 'missing',
      difficulty: 'easy',
      timeLimitSec: 180,
      text: `Fixed question ${i + 1}?`,
      reference: { answer: 'ref', keyPoints: [{ id: 'k1', text: 'a' }] },
    })),
  });
}

test('starting a fixed interview returns a job (202) and a second start is refused while one is open', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const r = await c.post('/api/interviews').send({ analysisId: analysis._id, mode: 'gap' });
  assert.equal(r.status, 202);
  assert.equal(r.body.job.type, 'questions');
  const j = await c.get(`/api/jobs/${r.body.job._id}`);
  assert.equal(j.status, 200);
  assert.ok(['queued', 'running'].includes(j.body.job.status));
  // another student cannot see this job
  const { c: other } = await student(app);
  assert.equal((await other.get(`/api/jobs/${r.body.job._id}`)).status, 404);
  await Job.deleteMany({ user: user._id });
  // an open session blocks a new start
  const s = await fixedSession(user._id, analysis._id);
  const again = await c.post('/api/interviews').send({ analysisId: analysis._id });
  assert.equal(again.status, 409);
  assert.equal(again.body.sessionId, String(s._id));
});

test('fixed interview: timer starts on first view, refresh does not reset it, expiry = timed out; completion queues scoring', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const s = await fixedSession(user._id, analysis._id, 2);
  const first = await c.get(`/api/interviews/${s._id}/current`);
  assert.equal(first.body.question.index, 0);
  assert.equal(first.body.question.reference, undefined, 'reference answers are never sent during the interview');
  // the student was away longer than the limit: question 1 is recorded as timed out on the next view
  await InterviewSession.updateOne({ _id: s._id }, { $set: { 'questions.0.shownAt': new Date(Date.now() - 400_000) } });
  const second = await c.get(`/api/interviews/${s._id}/current`);
  assert.equal(second.body.question.index, 1);
  assert.equal((await Answer.findOne({ session: s._id, questionIndex: 0 })).status, 'timed_out');
  // stale submit for question 0 -> 409 with where the interview really is
  const stale = await c.post(`/api/interviews/${s._id}/answer`).send({ index: 0, text: 'late', action: 'submit' });
  assert.equal(stale.status, 409);
  const done = await c.post(`/api/interviews/${s._id}/answer`).send({ index: 1, text: '', action: 'skip' });
  assert.equal(done.status, 200);
  assert.equal(done.body.status, 'completed');
  // scoring is a durable job; both answers score 0 by rule (no AI)
  assert.ok(await Job.exists({ type: 'score_session', key: `score:${s._id}` }));
  await drain();
  const results = await c.get(`/api/interviews/${s._id}/results`);
  assert.equal(results.body.scoring.status, 'done');
  assert.equal(results.body.overall, 0);
});

test('abandon: remaining questions are not_reached and scoring is queued', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const s = await fixedSession(user._id, analysis._id, 3);
  await c.get(`/api/interviews/${s._id}/current`);
  const r = await c.post(`/api/interviews/${s._id}/abandon`).send({});
  assert.equal(r.body.status, 'abandoned');
  assert.equal(await Answer.countDocuments({ session: s._id, status: 'not_reached' }), 3);
  await drain();
  assert.equal((await InterviewSession.findById(s._id)).scoring.status, 'done');
});

test('adaptive practice: the first question and every next step come from the job, with mastery change + feedback', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const start = await c.post('/api/interviews').send({ analysisId: analysis._id, mode: 'adaptive', goal: 'practice' });
  assert.equal(start.status, 201);
  const id = start.body.session._id;
  // before the job ran: "working"
  const waiting = await c.get(`/api/interviews/${id}/current`);
  assert.ok(waiting.body.working, 'the request does not wait for the step');
  assert.match(waiting.body.working.message, /first question/);
  await drain();
  const q1 = await c.get(`/api/interviews/${id}/current`);
  assert.equal(q1.body.question.index, 0);
  assert.ok(q1.body.question.reason, '"Why this question?"');
  assert.equal(q1.body.question.skill, 'Docker', 'practice starts with the weakest required skill');

  const sub = await c.post(`/api/interviews/${id}/answer`).send({ index: 0, text: '', action: 'skip' });
  assert.equal(sub.status, 200);
  assert.ok(sub.body.working, 'scoring runs in the background');
  await drain();
  const q2 = await c.get(`/api/interviews/${id}/current`);
  assert.equal(q2.body.question.index, 1);
  assert.ok(q2.body.lastResult, 'the step result is stored for the poll');
  assert.ok(q2.body.lastResult.id);
  assert.equal(q2.body.lastResult.cards.length, 1, 'practice shows feedback');
  assert.equal(q2.body.lastResult.cards[0].evaluation.score, 0);
  const docker = q2.body.lastResult.masteryChange.find((m) => m.skill === 'docker');
  assert.ok(docker.after < docker.before, 'a skipped answer lowers mastery');
  assert.notEqual(q2.body.question.skill, 'Docker', 'practice interleaves skills');
  // a refresh shows the same step result (the client shows it once per id)
  const again = await c.get(`/api/interviews/${id}/current`);
  assert.equal(again.body.lastResult.id, q2.body.lastResult.id);
  // a duplicate step job must not append a second question
  const { runAdaptiveStep } = await import('../src/services/adaptive/adaptiveSession.js');
  assert.deepEqual(await runAdaptiveStep(id), { skipped: 'a question is already waiting' });
  assert.equal((await InterviewSession.findById(id)).questions.length, 2);
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('adaptive assessment gives no feedback mid-session; item statistics count the answer', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const start = await c.post('/api/interviews').send({ analysisId: analysis._id, mode: 'adaptive', goal: 'assess' });
  const id = start.body.session._id;
  await drain();
  const q1 = await c.get(`/api/interviews/${id}/current`);
  const itemId = (await InterviewSession.findById(id)).questions[0].itemId;
  await c.post(`/api/interviews/${id}/answer`).send({ index: q1.body.question.index, text: '', action: 'skip' });
  await drain();
  const q2 = await c.get(`/api/interviews/${id}/current`);
  assert.equal(q2.body.lastResult.cards, undefined, 'assessment: no feedback cards');
  assert.ok(q2.body.lastResult.masteryChange.length);
  assert.equal((await Item.findById(itemId)).stats.n, 1);
  // delete my data recomputes the item statistics without this student's answers
  await c.post(`/api/interviews/${id}/abandon`).send({});
  await drain();
  const del = await c.delete('/api/auth/me/data').send({ confirm: 'DELETE' });
  assert.ok(del.body.deleted.answers >= 1);
  assert.equal((await Item.findById(itemId)).stats.n, 0);
});

test('demo account: no analyses, no fixed interviews, adaptive sessions never write new items, answers capped per IP', async () => {
  const user = await User.create({ name: 'Demo visitor', email: 'demo-test@demo.invalid', password: 'x'.repeat(20), isDemo: true, demoExpiresAt: new Date(Date.now() + 3600_000) });
  const jwt = (await import('jsonwebtoken')).default;
  const token = jwt.sign({ id: user._id, role: 'student' }, process.env.JWT_SECRET);
  const request = (await import('supertest')).default;
  const call = (m, url) => request(app)[m](url).set('Cookie', `pr_token=${token}`).set('X-Requested-With', 'fetch');
  const analysis = await makeAnalysis(user._id);

  const up = await call('post', '/api/analysis').field('jdText', 'x'.repeat(200)).attach('resume', Buffer.from('%PDF-1.4'), { filename: 'r.pdf', contentType: 'application/pdf' });
  assert.equal(up.status, 403);
  const fixed = await call('post', '/api/interviews').send({ analysisId: analysis._id, mode: 'gap' });
  assert.equal(fixed.status, 403);
  const start = await call('post', '/api/interviews').send({ analysisId: analysis._id, mode: 'adaptive', goal: 'practice' });
  assert.equal(start.status, 201);
  const id = start.body.session._id;
  assert.equal((await InterviewSession.findById(id)).adaptive.noWrite, true);

  let limited = null;
  for (let i = 0; i < 12 && !limited; i++) {
    await drain();
    const cur = await call('get', `/api/interviews/${id}/current`);
    if (cur.body.status !== 'in_progress' || !cur.body.question) break;
    const r = await call('post', `/api/interviews/${id}/answer`).send({ index: cur.body.question.index, text: '', action: 'skip' });
    if (r.status === 429) limited = i;
  }
  // the session ends at 10 questions (or earlier when the small test bank runs out); either way no AI writing
  assert.equal(await Item.countDocuments({}), 18, 'no new bank items were written');
  // expiry: the cleanup removes the account and its data
  await User.updateOne({ _id: user._id }, { $set: { demoExpiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call('get', '/api/auth/me')).status, 401);
  await cleanupDemoUsers();
  assert.equal(await User.exists({ _id: user._id }), null);
  assert.equal(await InterviewSession.countDocuments({ user: user._id }), 0);
});

test('demo answer cap: the 11th answer from one IP on one day is refused', async () => {
  const { takeDemoAnswer, DEMO } = await import('../src/services/demo.js');
  const ip = '203.0.113.9';
  for (let i = 0; i < DEMO.answersPerDay; i++) assert.equal(await takeDemoAnswer(ip), true);
  assert.equal(await takeDemoAnswer(ip), false);
  assert.equal(await takeDemoAnswer('203.0.113.10'), true, 'other visitors are not affected');
});

test('demo seed copy: fresh ids, references remapped, owner replaced', async () => {
  const seedUser = new mongoose.Types.ObjectId();
  const aId = new mongoose.Types.ObjectId();
  const sId = new mongoose.Types.ObjectId();
  const seed = {
    meta: { userId: seedUser },
    analyses: [{ _id: aId, user: seedUser, jdText: 'jd', resumeText: 'fictional', results: [] }],
    sessions: [{ _id: sId, user: seedUser, analysis: aId, phase: 'baseline', mode: 'gap', preset: 'standard', attemptNumber: 1, status: 'completed', questions: [] }],
  };
  const visitor = new mongoose.Types.ObjectId();
  await copySeedTo(visitor, seed);
  const s = await InterviewSession.findOne({ user: visitor }).lean();
  assert.ok(s);
  assert.notEqual(String(s._id), String(sId));
  const Analysis = (await import('../src/models/Analysis.js')).default;
  const a = await Analysis.findOne({ user: visitor }).lean();
  assert.equal(String(s.analysis), String(a._id));
  // copying twice works (new ids each time)
  await copySeedTo(new mongoose.Types.ObjectId(), seed);
});

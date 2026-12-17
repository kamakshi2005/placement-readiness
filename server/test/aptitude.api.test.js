// Phase 7 (D3): aptitude session API — answers never sent early, one session in progress, timer, re-teach after two
// wrong, learning step, results, Journey, delete-my-data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, stopTestApp, student } from './helpers/testApp.js';
import AptitudeSession from '../src/models/AptitudeSession.js';
import SkillMastery from '../src/models/SkillMastery.js';
import { readCard, isApproved } from '../src/services/aptitude/cards.js';

let app;
before(async () => {
  app = await startTestApp();
});
after(stopTestApp);

const SECRET_FIELDS = ['correctIndex', 'solutionSteps', 'mistake', 'distractorReasons', 'correct'];
const right = async (sessionId, index) => (await AptitudeSession.findById(sessionId).lean()).questions[index].correctIndex;

test('start → question view without the answer → answer → feedback with solution and mastery change', async () => {
  const { c, user } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5 });
  assert.equal(s.status, 201);
  const v = await c.get(`/api/aptitude/sessions/${s.body._id}`);
  assert.equal(v.status, 200);
  const q = v.body.current;
  assert.equal(q.number, 1);
  assert.equal(q.options.length, 4);
  assert.equal(q.cardFirst, 'card', 'topic card before the first question of a topic');
  assert.equal(q.card.draft, !isApproved(readCard(q.topic)), 'the Draft note shows exactly when the card is not approved');
  for (const f of SECRET_FIELDS) assert.equal(f in q, false, `${f} must not be sent before answering`);
  assert.doesNotMatch(JSON.stringify(v.body), /solutionSteps|correctIndex|distractorReasons/);

  const ci = await right(s.body._id, 0);
  const a = await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 0, choice: ci });
  assert.equal(a.status, 200);
  assert.equal(a.body.correct, true);
  assert.equal(a.body.correctIndex, ci);
  assert.ok(a.body.solutionSteps.length >= 3);
  assert.equal(a.body.change.before, 0.2);
  assert.ok(a.body.change.after > 0.4 && a.body.change.range.low < a.body.change.after);
  const snap = await SkillMastery.findOne({ user: user._id, skill: `aptitude:${q.topic}` }).lean();
  assert.equal(snap.domain, 'aptitude');

  // the same question cannot be answered twice; the next one has no answer either
  assert.equal((await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 0, choice: ci })).status, 409);
  const v2 = await c.get(`/api/aptitude/sessions/${s.body._id}`);
  assert.equal(v2.body.current.number, 2);
  for (const f of SECRET_FIELDS) assert.equal(f in v2.body.current, false);
});

test('one aptitude session in progress; it does not block a technical interview check; end early → results', async () => {
  const { c } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5 });
  const again = await c.post('/api/aptitude/sessions').send({ length: 5 });
  assert.equal(again.status, 409);
  assert.equal(again.body.sessionId, s.body._id);
  assert.equal((await c.get('/api/aptitude/sessions/current')).body.session._id, s.body._id);
  await c.get(`/api/aptitude/sessions/${s.body._id}`);
  await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 0, choice: (await right(s.body._id, 0) + 1) % 4 });
  const end = await c.post(`/api/aptitude/sessions/${s.body._id}/end`);
  assert.equal(end.body.status, 'completed');
  const r = (await c.get(`/api/aptitude/sessions/${s.body._id}`)).body.results;
  assert.equal(r.answered, 1);
  assert.equal(r.correct, 0);
  assert.equal(r.endedEarly, true);
  assert.equal(r.topics.length, 8);
  assert.ok(r.questions[0].mistake || r.questions[0].mistake === null);
  assert.ok(r.readinessBefore.value != null && r.readinessAfter.value != null);
  assert.equal((await c.get('/api/aptitude/sessions/current')).body.session, null);
  assert.equal((await c.post('/api/aptitude/sessions').send({ length: 5 })).status, 201, 'a new session after the old one ended');
});

test('a full session: two wrong in a row re-teaches with the simpler card; finishes at its length', async () => {
  const { c } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5, focus: 'time-work' });
  const id = s.body._id;
  let done = false;
  const cards = [];
  for (let i = 0; i < 5; i++) {
    const v = (await c.get(`/api/aptitude/sessions/${id}`)).body.current;
    assert.equal(v.topic, 'time-work');
    cards.push(v.cardFirst);
    const ci = await right(id, i);
    const a = await c.post(`/api/aptitude/sessions/${id}/answer`).send({ index: i, choice: i < 2 ? (ci + 1) % 4 : ci });
    done = a.body.done;
    if (i === 1) assert.ok(a.body.change.after < 0.2);
  }
  assert.deepEqual(cards.slice(0, 3), ['card', null, 'simpler']);
  assert.equal(done, true);
  const sess = await AptitudeSession.findById(id).lean();
  assert.equal(sess.status, 'completed');
  assert.equal(sess.questions[2].level, 'easy');
  const list = await c.get('/api/aptitude/sessions');
  assert.equal(list.body.sessions[0].answered, 5);
  assert.equal(list.body.sessions[0].correct, 3);
});

test('timer: an answer after the limit counts as timed out (wrong, half weight); timeout without a choice works', async () => {
  const { c } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5, timer: true });
  await c.post(`/api/aptitude/sessions/${s.body._id}/start`).send({ index: 0 }); // close the topic card
  const v = (await c.get(`/api/aptitude/sessions/${s.body._id}`)).body.current;
  assert.ok([60, 90, 120].includes(v.timeLimitSec));
  await AptitudeSession.updateOne({ _id: s.body._id }, { $set: { 'questions.0.shownAt': new Date(Date.now() - (v.timeLimitSec + 30) * 1000) } });
  const a = await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 0, choice: await right(s.body._id, 0) });
  assert.equal(a.body.timedOut, true);
  assert.equal(a.body.correct, false);
  await c.get(`/api/aptitude/sessions/${s.body._id}`);
  const t = await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 1, timeout: true });
  assert.equal(t.body.timedOut, true);
});

test('bad input: unknown topic / length / option, foreign or malformed session ids', async () => {
  const { c } = await student(app);
  assert.equal((await c.post('/api/aptitude/sessions').send({ length: 7 })).status, 400);
  assert.equal((await c.post('/api/aptitude/sessions').send({ focus: 'astrology' })).status, 400);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5 });
  await c.get(`/api/aptitude/sessions/${s.body._id}`);
  assert.equal((await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 0, choice: 9 })).status, 400);
  assert.equal((await c.get('/api/aptitude/sessions/not-an-id')).status, 404);
  const { c: other } = await student(app);
  assert.equal((await other.get(`/api/aptitude/sessions/${s.body._id}`)).status, 404);
  assert.equal((await c.get('/api/aptitude/topics')).body.topics.length, 8);
});

test('Journey shows the aptitude round once practised; delete-my-data removes aptitude sessions', async () => {
  const { c, user } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5 });
  await c.get(`/api/aptitude/sessions/${s.body._id}`);
  await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: 0, choice: await right(s.body._id, 0) });
  const j = (await c.get('/api/journey')).body;
  const apt = j.rounds.find((r) => r.id === 'aptitude');
  assert.equal(apt.status, 'in_progress');
  assert.equal(apt.summary.practised, 1);
  assert.equal(apt.summary.total, 8);
  assert.ok(apt.summary.range.low <= apt.summary.value && apt.summary.value <= apt.summary.range.high);
  assert.deepEqual(j.readiness.counted, ['aptitude']);
  assert.match(j.readiness.notCounted, /Technical and HR aren't attempted yet/);
  const del = await c.delete('/api/auth/me/data').send({ confirm: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal(await AptitudeSession.countDocuments({ user: user._id }), 0);
});

test('the in-memory mastery after an answer equals a full recompute from the database', async () => {
  const { recomputeMastery } = await import('../src/services/mastery/masteryService.js');
  const { c, user } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5 });
  for (let i = 0; i < 3; i++) {
    await c.get(`/api/aptitude/sessions/${s.body._id}`);
    const ci = await right(s.body._id, i);
    await c.post(`/api/aptitude/sessions/${s.body._id}/answer`).send({ index: i, choice: i === 1 ? (ci + 1) % 4 : ci });
  }
  const stored = await SkillMastery.find({ user: user._id, domain: 'aptitude' }).sort({ skill: 1 }).lean();
  const fresh = (await recomputeMastery(user._id, { domains: ['aptitude'] })).sort((a, b) => a.skill.localeCompare(b.skill));
  assert.deepEqual(stored.map((d) => [d.skill, d.p, d.status]), fresh.map((d) => [d.skill, d.p, d.status]));
  const sess = await AptitudeSession.findById(s.body._id).lean();
  assert.equal(sess.questions[0].pBefore, 0.2);
  assert.equal(sess.questions[1].pBefore, sess.questions[0].pAfter, 'before = the estimate shown after the previous answer');
});

test('readiness before / after on the results page starts from the existing aptitude progress', async () => {
  const { c } = await student(app);
  const first = await c.post('/api/aptitude/sessions').send({ length: 5, focus: 'percentages' });
  for (let i = 0; i < 5; i++) {
    await c.get(`/api/aptitude/sessions/${first.body._id}`);
    const r = await c.post(`/api/aptitude/sessions/${first.body._id}/answer`).send({ index: i, choice: await right(first.body._id, i) });
    if (r.body.done) break;
  }
  await c.post(`/api/aptitude/sessions/${first.body._id}/end`);
  const after1 = (await c.get(`/api/aptitude/sessions/${first.body._id}`)).body.results.readinessAfter.value;
  assert.ok(after1 > 0.25);
  const second = await c.post('/api/aptitude/sessions').send({ length: 5 });
  await c.post(`/api/aptitude/sessions/${second.body._id}/end`);
  const r2 = (await c.get(`/api/aptitude/sessions/${second.body._id}`)).body.results;
  assert.ok(Math.abs(r2.readinessBefore.value - after1) < 1e-9, 'the second session starts where the first ended');
});

test('timer: the clock does not run while the topic card is shown; the question is sent only after the card is closed', async () => {
  const { c } = await student(app);
  const s = await c.post('/api/aptitude/sessions').send({ length: 5, timer: true });
  const id = s.body._id;
  const v = (await c.get(`/api/aptitude/sessions/${id}`)).body.current;
  assert.equal(v.cardFirst, 'card');
  assert.equal(v.waitingForCard, true);
  assert.equal('stem' in v || 'options' in v, false, 'question hidden while the card is open');
  assert.equal((await AptitudeSession.findById(id).lean()).questions[0].shownAt, undefined, 'clock not started');
  assert.equal((await c.post(`/api/aptitude/sessions/${id}/answer`).send({ index: 0, choice: 0 })).status, 409, 'cannot answer before starting');
  // reading the card for a long time costs nothing: pretend the session was created 10 minutes ago
  await AptitudeSession.updateOne({ _id: id }, { $set: { createdAt: new Date(Date.now() - 600000) } });
  const started = (await c.post(`/api/aptitude/sessions/${id}/start`).send({ index: 0 })).body.current;
  assert.ok(started.stem && started.options.length === 4);
  assert.equal(started.secondsLeft, started.timeLimitSec, 'full time after closing the card');
  const a = await c.post(`/api/aptitude/sessions/${id}/answer`).send({ index: 0, choice: await right(id, 0) });
  assert.equal(a.body.timedOut, false);
  assert.equal(a.body.correct, true);
  // the next question on the same topic has no card: shown (and timed) at once
  const next = (await c.get(`/api/aptitude/sessions/${id}`)).body.current;
  assert.equal(next.cardFirst, null);
  assert.ok(next.stem && !next.waitingForCard);
  // untimed sessions show the question next to the card straight away
  const { c: c2 } = await student(app);
  const u = await c2.post('/api/aptitude/sessions').send({ length: 5 });
  const uv = (await c2.get(`/api/aptitude/sessions/${u.body._id}`)).body.current;
  assert.ok(uv.stem && !uv.waitingForCard);
});

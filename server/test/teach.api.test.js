// Phase 8 (D–F): teach-first in adaptive practice, through the real API and job queue. Lessons are inserted
// directly (writing them needs the AI, covered in teach.lesson.test.js); answers are skipped (score 0 by rule) or
// given a stored evaluation, so no AI call is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, stopTestApp, student, makeAnalysis, makeItems, admin } from './helpers/testApp.js';
import { drain } from '../src/services/jobs/queue.js';
import InterviewSession from '../src/models/InterviewSession.js';
import Answer from '../src/models/Answer.js';
import AnswerEvaluation from '../src/models/AnswerEvaluation.js';
import Analysis from '../src/models/Analysis.js';
import Lesson from '../src/models/Lesson.js';
import LessonView from '../src/models/LessonView.js';
import SkillMastery from '../src/models/SkillMastery.js';
import StudyAssignment from '../src/models/StudyAssignment.js';
import User from '../src/models/User.js';

let app;
const now = new Date();
const content = (name) => ({
  what: `${name} is a tool. It does a useful job for developers every day in real projects.`,
  why: `Teams use ${name} at work.`,
  how: ['Point one about it.', 'Point two about it.', 'Point three about it.'],
  example: { kind: 'scenario', text: `A developer uses ${name}.` },
  mistakes: ['A common mistake and what to do instead.'],
  simpler: { text: `${name} in plain words, step by step.`, example: 'A worked example.' },
});
before(async () => {
  app = await startTestApp();
  await makeItems(['docker', 'sql'], 3);
  for (const [skill, name] of [['docker', 'Docker'], ['sql', 'SQL']]) {
    await Lesson.create({
      skill,
      name,
      status: 'ai_checked',
      content: content(name),
      links: [
        { url: `https://docs.docker.com/${skill}`, finalUrl: `https://docs.docker.com/${skill}`, host: 'docs.docker.com', title: name, ok: true, checkedAt: now },
        { url: 'https://invented.example/x', ok: false, reason: 'host invented.example is not on the allowlist', checkedAt: now },
      ],
      writer: { model: 'test', task: 'lesson' },
      check: { passed: true, notes: 'internal reviewer notes' },
    });
  }
});
after(stopTestApp);

const start = async (c, analysisId, goal = 'practice') => {
  const r = await c.post('/api/interviews').send({ analysisId, mode: 'adaptive', goal });
  assert.equal(r.status, 201, r.text);
  await drain();
  return r.body.session._id;
};
const current = async (c, id) => (await c.get(`/api/interviews/${id}/current`)).body;
const skip = async (c, id, index) => {
  const r = await c.post(`/api/interviews/${id}/answer`).send({ index, text: '', action: 'skip' });
  assert.equal(r.status, 200, r.text);
  await drain();
  return current(c, id);
};
const lessonAction = async (c, id, action) => {
  const r = await c.post(`/api/interviews/${id}/lesson`).send({ action });
  assert.equal(r.status, 200, r.text);
  await drain();
  return current(c, id);
};
const sqlOnly = (userId, status = 'matched') =>
  Analysis.create({
    user: userId,
    jdTitle: 'SQL role',
    jdText: 'x'.repeat(200),
    resumeText: 'fictional',
    jdSkills: [{ name: 'SQL', importance: 'required' }],
    results: [{ jdSkill: 'SQL', canonical: 'sql', importance: 'required', status, method: 'exact' }],
    matchScore: 50,
  });

test('MISSING skill: the lesson comes first (no question sent), with "check me"; continue -> practice on that skill', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id); // Docker missing, SQL matched
  const id = await start(c, analysis._id);
  const s1 = await current(c, id);
  assert.ok(s1.lesson, 'a lesson is waiting');
  assert.equal(s1.question, undefined, 'no question before the lesson');
  assert.equal(s1.lesson.skill, 'docker');
  assert.equal(s1.lesson.kind, 'lesson');
  assert.equal(s1.lesson.offerCheck, true, '"I already know this — check me"');
  assert.deepEqual(s1.lesson.links.map((l) => l.host), ['docs.docker.com'], 'only checked links');
  assert.equal(JSON.stringify(s1).includes('invented.example'), false);
  assert.equal(JSON.stringify(s1).includes('internal reviewer notes'), false);
  assert.equal(s1.lesson.note, 'Written by AI and checked by a second model.');

  const s2 = await lessonAction(c, id, 'continue');
  assert.equal(s2.question.skill, 'Docker', 'practice on the skill right after its lesson');
  assert.equal(s2.question.purpose, undefined, 'a practice question, not a check');
  const views = await LessonView.find({ session: id }).lean();
  assert.equal(views.length, 1);
  assert.equal(views[0].learn, true);
  assert.equal(views[0].action, 'continue');
  // a second close is stale
  assert.equal((await c.post(`/api/interviews/${id}/lesson`).send({ action: 'continue' })).status, 409);
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('"check me": the quick check (medium) comes next; a failed check opens the lesson again (no check offer)', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const id = await start(c, analysis._id);
  const s2 = await lessonAction(c, id, 'check_me');
  assert.equal(s2.question.skill, 'Docker');
  assert.equal(s2.question.purpose, 'quick_check');
  assert.match(s2.question.reason, /go straight to practice/);
  const session = await InterviewSession.findById(id).lean();
  assert.equal(session.questions[0].difficulty, 'medium');
  assert.equal((await LessonView.findOne({ session: id }).lean()).learn, false, 'check me = no learning step');

  const s3 = await skip(c, id, 0); // score 0 -> check failed
  assert.ok(s3.lesson, 'the lesson opens again');
  assert.equal(s3.lesson.offerCheck, false);
  assert.equal(s3.lastResult.cards.length, 1, 'the check answer still gets its feedback');
  assert.equal((await InterviewSession.findById(id).lean()).adaptive.teach.find((t) => t.skill === 'docker').outcome, 'failed');
  const s4 = await lessonAction(c, id, 'continue');
  assert.equal(s4.question.skill, 'Docker');
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('MATCHED skill: quick check first; "I haven\'t learned this yet" = no evidence, then the lesson', async () => {
  const { c, user } = await student(app);
  const analysis = await sqlOnly(user._id, 'matched');
  const id = await start(c, analysis._id);
  const s1 = await current(c, id);
  assert.equal(s1.question.purpose, 'quick_check');
  assert.match(s1.question.reason, /straight to practice/);
  assert.equal(s1.question.notLearnedOffer, true);
  const r = await c.post(`/api/interviews/${id}/not-learned`).send({ index: 0 });
  assert.equal(r.status, 200, r.text);
  await drain();
  const s2 = await current(c, id);
  assert.ok(s2.lesson);
  assert.equal(s2.lesson.skill, 'sql');
  assert.equal(s2.lastResult?.cards, undefined, 'no feedback card for "not learned yet"');
  const a = await Answer.findOne({ session: id, questionIndex: 0 }).lean();
  assert.equal(a.status, 'not_reached');
  assert.equal(a.notLearned, true);
  assert.equal(a.purpose, 'quick_check');
  const m = await SkillMastery.findOne({ user: user._id, skill: 'sql' }).lean();
  assert.equal(m?.evidence?.length || 0, 0, '"not learned yet" is no evidence');
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('quick check PASSED (score >= 75 and P >= 60 %): no lesson, straight to practice', async () => {
  const { c, user } = await student(app);
  const analysis = await sqlOnly(user._id, 'matched');
  const id = await start(c, analysis._id);
  const s1 = await current(c, id);
  assert.equal(s1.question.purpose, 'quick_check');
  // answer it, then store a high score (as the scorer would) before the step job runs
  await c.post(`/api/interviews/${id}/answer`).send({ index: 0, text: 'A good answer about SQL.', action: 'submit' });
  const ans = await Answer.findOne({ session: id, questionIndex: 0 });
  const ev = await AnswerEvaluation.create({ answer: ans._id, session: id, user: user._id, questionIndex: 0, version: 1, method: 'auto', autoReason: 'test', score: 92, keyPoints: [], confidence: { value: 1 } });
  await Answer.updateOne({ _id: ans._id }, { $set: { evaluation: ev._id, score: 92, scoreConfidence: 1 } });
  await drain();
  const s2 = await current(c, id);
  assert.equal(s2.lesson, undefined, 'no lesson');
  assert.ok(s2.question, 'next question');
  const st = (await InterviewSession.findById(id).lean()).adaptive.teach.find((t) => t.skill === 'sql');
  assert.equal(st.outcome, 'passed');
  assert.ok(st.checkP >= 0.6);
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('re-teach: a score < 40 after the lesson shows the simpler explanation once; the next question is one level easier', async () => {
  const { c, user } = await student(app);
  const analysis = await sqlOnly(user._id, 'missing');
  const id = await start(c, analysis._id);
  const s1 = await current(c, id);
  assert.equal(s1.lesson.kind, 'lesson');
  const s2 = await lessonAction(c, id, 'continue');
  const level1 = (await InterviewSession.findById(id).lean()).questions[0].difficulty;
  const s3 = await skip(c, id, s2.question.index);
  assert.ok(s3.lesson, 're-teach');
  assert.equal(s3.lesson.kind, 'simpler');
  assert.equal(s3.lesson.offerCheck, false);
  const s4 = await lessonAction(c, id, 'continue');
  const q = (await InterviewSession.findById(id).lean()).questions[s4.question.index];
  const order = ['easy', 'medium', 'hard'];
  assert.ok(order.indexOf(q.difficulty) <= Math.max(0, order.indexOf(level1) - 1) || q.difficulty === 'easy', `${level1} -> ${q.difficulty}`);
  const s5 = await skip(c, id, s4.question.index);
  assert.equal(s5.lesson, undefined, 'the simpler explanation is shown once per session');
  const views = await LessonView.find({ session: id }).sort({ shownAt: 1 }).lean();
  assert.deepEqual(views.map((v) => v.kind), ['lesson', 'simpler']);
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

const scoreAnswer = async (id, userId, index, score) => {
  const ans = await Answer.findOne({ session: id, questionIndex: index });
  const ev = await AnswerEvaluation.create({ answer: ans._id, session: id, user: userId, questionIndex: index, version: 1, method: 'auto', autoReason: 'test', score, keyPoints: [], confidence: { value: 1 } });
  await Answer.updateOne({ _id: ans._id }, { $set: { evaluation: ev._id, score, scoreConfidence: 1 } });
};

test('refresher: a lesson seen in an earlier session is OFFERED, can be skipped (missing skill -> quick check); a failed check still forces it', async () => {
  const { c, user } = await student(app);
  const analysis = await sqlOnly(user._id, 'missing');
  const id1 = await start(c, analysis._id);
  const a = await current(c, id1);
  assert.equal(a.lesson.refresher, false, 'first time: the lesson itself');
  await lessonAction(c, id1, 'continue');
  await c.post(`/api/interviews/${id1}/abandon`).send({});
  await drain();

  const id2 = await start(c, analysis._id);
  const b = await current(c, id2);
  assert.equal(b.lesson.skill, 'sql');
  assert.equal(b.lesson.refresher, true, '"Want a quick refresher?"');
  assert.ok(b.lesson.content?.what, 'the lesson travels with the offer (shown if the student asks)');
  const b2 = await lessonAction(c, id2, 'skip');
  assert.equal(b2.question.purpose, 'quick_check', 'skipping a lesson-first refresher = check me');
  const v = await LessonView.findOne({ session: id2 }).lean();
  assert.equal(v.action, 'skip');
  assert.equal(v.learn, false, 'no learning step for a skipped refresher');
  const b3 = await skip(c, id2, b2.question.index); // failed check
  assert.ok(b3.lesson, 'a failed check still shows the lesson');
  assert.equal(b3.lesson.refresher, false, 'forced, not offered');
  assert.equal((await c.post(`/api/interviews/${id2}/lesson`).send({ action: 'skip' })).status, 200);
  assert.equal((await LessonView.findOne({ session: id2 }).sort({ shownAt: -1 }).lean()).action, 'continue', '"skip" on a forced lesson counts as read');
  await c.post(`/api/interviews/${id2}/abandon`).send({});
});

test('mid-session drop: a skill that started >= 40 % and falls below it gets the lesson once (reason "drop")', async () => {
  const { c, user } = await student(app);
  const analysis = await sqlOnly(user._id, 'matched');
  const id = await start(c, analysis._id);
  const s1 = await current(c, id);
  assert.equal(s1.question.purpose, 'quick_check');
  await c.post(`/api/interviews/${id}/answer`).send({ index: 0, text: 'A good answer about SQL.', action: 'submit' });
  await scoreAnswer(id, user._id, 0, 92);
  await drain();
  let s = await current(c, id);
  assert.equal(s.lesson, undefined, 'check passed: no lesson');
  const st0 = (await InterviewSession.findById(id).lean()).adaptive.teach.find((t) => t.skill === 'sql');
  assert.ok(st0.pStart >= 0.4, `started at ${st0.pStart}`);
  for (let k = 0; k < 3 && !s.lesson && s.question; k++) s = await skip(c, id, s.question.index);
  assert.ok(s.lesson, 'the lesson after the drop');
  assert.equal(s.lesson.kind, 'lesson');
  assert.equal(s.lesson.reason, 'drop');
  assert.equal(s.lesson.refresher, false);
  s = await lessonAction(c, id, 'continue');
  for (let k = 0; k < 3 && s.question; k++) {
    s = await skip(c, id, s.question.index);
    if (s.lesson) {
      assert.equal(s.lesson.kind, 'simpler', 'never the full lesson twice in one session');
      s = await lessonAction(c, id, 'continue');
    }
  }
  const kinds = (await LessonView.find({ session: id }).lean()).map((v) => v.kind);
  assert.equal(kinds.filter((k) => k === 'lesson').length, 1);
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('re-teach never leads to a HARDER question: with only hard items left, another skill is asked this turn', async () => {
  const { c, user } = await student(app);
  const Item = (await import('../src/models/Item.js')).default;
  await Item.insertMany([1, 2, 3].map((i) => ({ skill: 'kafka', name: 'Kafka', level: 'hard', active: true, text: `Hard Kafka question ${i} ${Math.random()}?`, reference: { answer: 'r', keyPoints: [{ id: 'k1', text: 'a' }, { id: 'k2', text: 'b' }, { id: 'k3', text: 'c' }] } })));
  await Lesson.create({ skill: 'kafka', name: 'Kafka', status: 'ai_checked', content: content('Kafka'), links: [], writer: { model: 'test', task: 'lesson' }, check: { passed: true } });
  const analysis = await Analysis.create({
    user: user._id,
    jdTitle: 'Kafka role',
    jdText: 'x'.repeat(200),
    resumeText: 'fictional',
    jdSkills: [{ name: 'Kafka', importance: 'required' }, { name: 'SQL', importance: 'required' }],
    results: [
      { jdSkill: 'Kafka', canonical: 'kafka', importance: 'required', status: 'missing', method: 'exact' },
      { jdSkill: 'SQL', canonical: 'sql', importance: 'required', status: 'matched', method: 'exact' },
    ],
    matchScore: 50,
  });
  const id = await start(c, analysis._id);
  // like a demo session: the bank cannot grow (a normal session would write an easier Kafka item instead)
  await InterviewSession.updateOne({ _id: id }, { $set: { 'adaptive.noWrite': true } });
  assert.equal((await current(c, id)).lesson.skill, 'kafka');
  const s2 = await lessonAction(c, id, 'continue');
  assert.equal(s2.question.skill, 'Kafka', 'hard is the only level: the normal fallback');
  const s3 = await skip(c, id, s2.question.index);
  assert.equal(s3.lesson.kind, 'simpler');
  const s4 = await lessonAction(c, id, 'continue');
  assert.notEqual(s4.question.skill, 'Kafka', 'no easier Kafka question left -> another skill, not a harder one');
  // SQL is matched -> quick check; in a no-write (demo) session "not learned yet" only appears if SQL has a lesson
  assert.equal(s4.question.purpose, 'quick_check');
  assert.equal(s4.question.notLearnedOffer, true, 'SQL has a lesson');
  await Lesson.updateOne({ skill: 'sql' }, { $set: { status: 'flagged' } });
  assert.equal((await current(c, id)).question.notLearnedOffer, false, 'no usable lesson + no writing -> no button');
  assert.equal((await c.post(`/api/interviews/${id}/not-learned`).send({ index: s4.question.index })).status, 400);
  await Lesson.updateOne({ skill: 'sql' }, { $set: { status: 'ai_checked' } });
  const st = (await InterviewSession.findById(id).lean()).adaptive.teach.find((t) => t.skill === 'kafka');
  assert.equal(st.dropLevel, true, 'the next Kafka question will still be easier');
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('mastery: a lesson the student read adds its learning step before the next answer on the skill', async () => {
  const { c, user } = await student(app);
  const analysis = await sqlOnly(user._id, 'missing');
  const id = await start(c, analysis._id);
  const s2 = await lessonAction(c, id, 'continue');
  await skip(c, id, s2.question.index);
  const m = await SkillMastery.findOne({ user: user._id, skill: 'sql' }).lean();
  assert.equal(m.evidence[0].learnBefore, 0.1, 'lesson step (TEACH.learn.lesson) before the first answer');
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('assessment never teaches', async () => {
  const { c, user } = await student(app);
  const analysis = await makeAnalysis(user._id);
  const id = await start(c, analysis._id, 'assess');
  const s1 = await current(c, id);
  assert.equal(s1.lesson, undefined);
  assert.ok(s1.question);
  assert.equal(s1.question.purpose, undefined);
  await c.post(`/api/interviews/${id}/abandon`).send({});
});

test('study arm PRACTICE-ONLY: no lesson anywhere; same quick check for matched skills; lessons cannot be opened', async () => {
  process.env.STUDY_ARMS = 'on';
  try {
    const { c, user } = await student(app);
    // fix the arms: databases (SQL) and devops-cloud (Docker) both practice-only for this student
    for (const [group, skill] of [['databases', 'sql'], ['devops-cloud', 'docker']]) {
      await StudyAssignment.create({ user: user._id, group, category: group, arm: 'practice_only', seed: 'test', order: 0, taxonomyVersion: 't1', skills: [skill] });
    }
    const analysis = await makeAnalysis(user._id); // Docker missing, SQL matched
    const id = await start(c, analysis._id);
    const s1 = await current(c, id);
    assert.equal(s1.lesson, undefined, 'missing skill: no lesson in practice-only');
    assert.equal(s1.question.skill, 'Docker');
    assert.equal(s1.question.purpose, undefined);
    const s2 = await skip(c, id, 0);
    assert.equal(s2.lesson, undefined);
    assert.equal(s2.question.skill, 'SQL');
    assert.equal(s2.question.purpose, 'quick_check', 'the same check question in both arms');
    assert.doesNotMatch(s2.question.reason, /lesson/i);
    assert.equal(s2.question.notLearnedOffer, false, 'no "not learned" button in practice-only');
    assert.equal((await c.post(`/api/interviews/${id}/not-learned`).send({ index: 1 })).status, 400);
    const s3 = await skip(c, id, 1);
    assert.equal(s3.lesson, undefined, 'a failed check gives no lesson in practice-only');
    assert.equal((await c.get('/api/lessons/docker')).status, 404);
    assert.deepEqual((await c.get('/api/lessons?skills=docker,sql')).body.skills, []);
    await c.post(`/api/interviews/${id}/abandon`).send({});
  } finally {
    delete process.env.STUDY_ARMS;
  }
});

test('study arms ON: groups assigned within student (Docker and SQL are different groups -> different arms); demo = teach-first', async () => {
  process.env.STUDY_ARMS = 'on';
  try {
    const { armsFor } = await import('../src/services/teach/study.js');
    const { user } = await student(app);
    const arms = await armsFor({ _id: user._id }, ['docker', 'sql', 'mongodb']);
    assert.notEqual(arms.get('docker'), arms.get('sql'), 'two groups -> one in each arm');
    assert.equal(arms.get('sql'), arms.get('mongodb'), 'SQL and MongoDB share the databases group');
    const rows = await StudyAssignment.find({ user: user._id }).lean();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.find((r) => r.group === 'databases').skills.sort(), ['mongodb', 'sql']);
    const again = await armsFor({ _id: user._id }, ['sql', 'docker']);
    assert.deepEqual([...again], [...arms].filter(([k]) => k !== 'mongodb').sort(([a], [b]) => (a === 'sql' ? -1 : b === 'sql' ? 1 : 0)), 'never reassigned');
    const demoArms = await armsFor({ _id: user._id, isDemo: true }, ['docker']);
    assert.equal(demoArms.get('docker'), 'teach_first');
  } finally {
    delete process.env.STUDY_ARMS;
  }
});

test('lessons outside a session + admin review: approve, flag (flagged lessons are never shown)', async () => {
  const { c } = await student(app);
  const r = await c.get('/api/lessons/Docker');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.lesson.links.map((l) => l.host), ['docs.docker.com']);
  assert.deepEqual((await c.get('/api/lessons?skills=Docker,SQL,Rust')).body.skills.sort(), ['docker', 'sql']);
  const { c: a } = await admin(app);
  const list = (await a.get('/api/admin/lessons')).body.lessons;
  const docker = list.find((l) => l.skill === 'docker');
  assert.equal(docker.coverage.items, 9);
  assert.equal((await c.get('/api/admin/lessons')).status, 403, 'admin only');
  assert.equal((await a.post(`/api/admin/lessons/${docker._id}/approve`).send({})).body.lesson.status, 'approved');
  assert.equal((await c.get('/api/lessons/docker')).body.lesson.note, null, 'approved: no AI note');
  await a.post(`/api/admin/lessons/${docker._id}/flag`).send({ reason: 'wrong claim' });
  assert.equal((await c.get('/api/lessons/docker')).status, 404);
  await a.post(`/api/admin/lessons/${docker._id}/approve`).send({});
  assert.equal((await a.get('/api/admin/study-arms')).body.on, false);
});

test('delete my data also removes lesson views and study assignments', async () => {
  const { c, user } = await student(app);
  await LessonView.create({ user: user._id, skill: 'sql', kind: 'lesson', shownAt: new Date() });
  await StudyAssignment.create({ user: user._id, group: 'databases', arm: 'teach_first', seed: 'x' });
  const r = await c.delete('/api/auth/me/data').send({ confirm: 'DELETE', deleteAccount: false });
  assert.equal(r.status, 200, r.text);
  assert.equal(await LessonView.countDocuments({ user: user._id }), 0);
  assert.equal(await StudyAssignment.countDocuments({ user: user._id }), 0);
  assert.ok(await User.exists({ _id: user._id }));
});

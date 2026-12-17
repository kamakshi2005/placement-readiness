// Phase 8 (C): lesson writing, checking, links and item coverage. AI calls replay recorded fixtures (a real lesson
// for "git", recorded once with RECORD_LESSON=1); link fetches are mocked (no network).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { codeProblems, judgeCheck, coverageVerdict, lessonView, ensureLesson, flashLessonsToday, lessonPrompt } from '../src/services/teach/lessonWriter.js';
import { visibleLinks } from '../src/services/teach/links.js';
import Lesson from '../src/models/Lesson.js';
import Item from '../src/models/Item.js';

if (process.env.RECORD_LESSON) await import('dotenv/config'); // recording needs the API key
process.env.LLM_MODE = process.env.RECORD_LESSON ? 'record' : 'replay';
let mongod;
before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Lesson.syncIndexes();
});
after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

const good = {
  what: 'Git is a version control system. It records every change to your project files, so you can see the history and go back.',
  why: 'Every software team uses it to work on the same code without overwriting each other, to review changes before they go live, and to find out when and why a bug was introduced.',
  how: ['A repository stores the files and their full history.', 'A commit is a saved snapshot with a message.', 'A branch lets you work on a change without touching the main line.'],
  example: { kind: 'code', language: 'bash', text: 'git add app.js\ngit commit -m "Add login"' },
  mistakes: ['Committing everything at once with a vague message: make small commits that say what changed.', 'Working directly on the main branch: create a branch for each change and merge it when it is ready.'],
  simpler: { text: 'Think of saving a game. Each commit is a save point you can return to. In plain words: a commit stores the state of all tracked files at that moment.', example: 'You commit before a big change, break something, and go back to the commit.' },
  links: [],
};

test('code rules: shape, length, no URLs inside the text', () => {
  assert.deepEqual(codeProblems(good), []);
  assert.match(codeProblems({ ...good, how: ['one'] }).join(), /3-5 points/);
  assert.match(codeProblems({ ...good, mistakes: [] }).join(), /1-2 entries/);
  assert.match(codeProblems({ ...good, what: good.what + ' See https://git-scm.com for more.' }).join(), /URL inside the lesson text/);
  assert.match(codeProblems({ ...good, simpler: { text: '', example: '' } }).join(), /simpler/);
  assert.match(codeProblems({ ...good, what: 'word '.repeat(500) }).join(), /length/);
});

test('check verdict = all five AI answers true AND no code problems', () => {
  const ok = { correct: true, onSkill: true, fresherLevel: true, exampleConsistent: true, simplerSameIdea: true, problems: [] };
  assert.equal(judgeCheck(ok, good).passed, true);
  const bad = judgeCheck({ ...ok, correct: false, problems: ['git pull does not delete branches'] }, good);
  assert.equal(bad.passed, false);
  assert.match(bad.notes, /correct = false.*git pull/);
  assert.equal(judgeCheck(ok, { ...good, how: [] }).passed, false);
});

test('coverage verdict: covered = the lesson example, or >= half the key points taught (unknown ids ignored)', () => {
  const item = { reference: { keyPoints: [{ id: 'k1' }, { id: 'k2' }, { id: 'k3' }, { id: 'k4' }] } };
  assert.deepEqual(coverageVerdict(item, { taughtKeyPoints: ['k1', 'k2'], asExample: false }), { covered: true, asExample: false, taughtKeyPoints: ['k1', 'k2'] });
  assert.equal(coverageVerdict(item, { taughtKeyPoints: ['k1', 'k9'], asExample: false }).covered, false);
  assert.equal(coverageVerdict(item, { taughtKeyPoints: [], asExample: true }).covered, true);
});

test('lesson view for students: content, provenance note, ONLY passed fresh links; never check notes or rejected URLs', () => {
  const now = new Date();
  const lesson = {
    skill: 'git', name: 'Git', version: 1, status: 'ai_checked', content: good,
    check: { notes: 'secret reviewer notes' }, writer: { lastResort: true },
    links: [{ url: 'https://git-scm.com/book', ok: true, title: 'Git - Book', host: 'git-scm.com', checkedAt: now }, { url: 'https://invented.example/git', ok: false, reason: 'host not on the allowlist', checkedAt: now }],
  };
  const v = lessonView(lesson, { visible: (l) => visibleLinks(l, now) });
  assert.deepEqual(v.links.map((l) => l.url), ['https://git-scm.com/book']);
  assert.equal(v.note, 'Written by AI and checked by a second model.');
  assert.equal(v.backupModel, true);
  assert.equal(JSON.stringify(v).includes('secret reviewer notes'), false);
  assert.equal(JSON.stringify(v).includes('invented.example'), false);
  assert.equal(lessonView({ ...lesson, status: 'approved' }, { visible: () => [] }).note, null);
});

test('the prompt asks for links only in "links" and passes reviewer notes on a rewrite', () => {
  assert.match(lessonPrompt({ name: 'Git' }), /Never put URLs anywhere else/);
  assert.match(lessonPrompt({ name: 'Git', notes: 'wrong claim about rebase' }), /rejected.*\n.*wrong claim about rebase/);
});

// fake web: git-scm.com pages have a Git title, everything else is 404
const fakeFetch = async (url) => {
  const u = new URL(url);
  const html = u.hostname.endsWith('git-scm.com') ? '<title>Git - Documentation</title>' : '<title>Not found</title>';
  return new Response(html, { status: u.hostname.endsWith('git-scm.com') ? 200 : 404, headers: { 'content-type': 'text/html' } });
};

test('ensureLesson (recorded real lesson for git): written once, checked, links verified, items judged for coverage', async () => {
  const items = await Item.insertMany(
    [
      ['easy', 'What is a commit in Git?', ['A commit is a snapshot of the tracked files', 'It has a message describing the change', 'It is identified by a hash']],
      ['hard', 'How would you recover a branch that was deleted by mistake in Git?', ['Use git reflog to find the last commit of the branch', 'Create a new branch at that commit', 'Reflog entries expire after a while']],
    ].map(([level, text, kps]) => ({ skill: 'git', name: 'Git', level, text, active: true, reference: { answer: 'Reference.', keyPoints: kps.map((t, i) => ({ id: `k${i + 1}`, text: t })) } }))
  );
  const lesson = await ensureLesson({ skill: 'git', name: 'Git' }, { fetchImpl: fakeFetch });
  assert.ok(lesson, 'a usable lesson');
  assert.equal(lesson.status, 'ai_checked');
  assert.equal(lesson.check.passed, true);
  assert.equal(lesson.writer.task, 'lesson');
  assert.deepEqual(codeProblems(lesson.content), []);
  for (const l of lesson.links) {
    assert.equal(l.ok, new URL(l.finalUrl || l.url).hostname.endsWith('git-scm.com') && l.reason === undefined, `${l.url}: ${l.reason}`);
  }
  assert.ok(lesson.links.some((l) => l.source === 'common'), 'the hand-picked candidate is checked too');
  const judged = await Item.find({ _id: { $in: items.map((i) => i._id) } }).lean();
  for (const it of judged) assert.equal(it.lessonCoverage?.lessonVersion, 1, 'every item judged');
  // a second call reuses the stored lesson (no new AI call: replay would fail on an unrecorded prompt)
  const again = await ensureLesson({ skill: 'git', name: 'Git' }, { fetchImpl: fakeFetch });
  assert.equal(String(again._id), String(lesson._id));
  assert.equal(await flashLessonsToday(), 1);
});

test('failed / flagged lessons are never returned; no write when not allowed', async () => {
  await Lesson.create({ skill: 'cobol', name: 'COBOL', status: 'failed', content: good });
  await Lesson.create({ skill: 'fortran', name: 'Fortran', status: 'flagged', content: good });
  assert.equal(await ensureLesson({ skill: 'cobol', name: 'COBOL' }), null);
  assert.equal(await ensureLesson({ skill: 'fortran', name: 'Fortran' }), null);
  assert.equal(await ensureLesson({ skill: 'ada', name: 'Ada' }, { allowWrite: false }), null);
  assert.equal(await Lesson.countDocuments({ skill: 'ada' }), 0);
});

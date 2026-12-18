// Phase 8 (after review): human lesson edits as new versions, approvals, and the demo file carrying newer versions
// to production.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startTestApp, stopTestApp } from './helpers/testApp.js';
import Lesson from '../src/models/Lesson.js';
import { applyEdits, editLesson, approveLesson } from '../src/services/teach/lessonEdit.js';
import { loadDemoLessons } from '../src/services/teach/demoLessons.js';
import { flashLessonsToday, lessonView } from '../src/services/teach/lessonWriter.js';

const content = () => ({
  what: 'Docker packages an application with everything it needs into a container, a lightweight isolated environment. It runs the same way on every computer.',
  why: 'Teams use Docker so code behaves the same in development, testing and production, which removes many works-on-my-machine bugs. A new team member can start the whole project with one command instead of installing a database, a runtime and many tools by hand, and the same image that passed the tests is the one that goes to the servers, so fewer surprises reach real users after a release.',
  how: ['Write a Dockerfile with the setup steps.', 'Build an image from it.', 'Run the image as a container.'],
  example: { kind: 'code', language: 'dockerfile', text: '# inside a Node.js project\nFROM node:18-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "app.js"]' },
  mistakes: ['Keeping data only inside the container; data is deleted when the container stops. Use volumes.', 'Using very large base images.'],
  simpler: { text: 'Docker bundles a program with what it needs. First you write the steps, then Docker builds a package, then anyone can run it.', example: 'A teammate runs the image and the app starts with Node.js 18.' },
});
const noFetch = async () => new Response('<title>x</title>', { status: 404, headers: { 'content-type': 'text/html' } });

let app;
before(async () => (app = await startTestApp()));
after(stopTestApp);

test('applyEdits: exact find/replace per field; missing, repeated or unknown targets fail loudly', () => {
  const c = content();
  const out = applyEdits(c, [
    { field: 'mistakes.0', find: 'when the container stops', replace: 'when the container is removed' },
    { field: 'example.text', find: 'node:18-alpine', replace: 'node:20-alpine' },
    { field: 'example', set: { kind: 'scenario', text: 'A scenario.' } },
  ]);
  assert.match(out.mistakes[0], /when the container is removed/);
  assert.deepEqual(out.example, { kind: 'scenario', text: 'A scenario.' });
  assert.match(c.mistakes[0], /stops/, 'the input is not changed');
  assert.throws(() => applyEdits(c, [{ field: 'what', find: 'not there', replace: 'x' }]), /found 0 times/);
  assert.throws(() => applyEdits(c, [{ field: 'why', find: 'the', replace: 'x' }]), /found \d+ times/);
  assert.throws(() => applyEdits(c, [{ field: 'writer', set: {} }]), /unknown field/);
  assert.throws(() => applyEdits(c, [{ field: 'how.9', find: 'a', replace: 'b' }]), /does not exist/);
  assert.throws(() => applyEdits(c, []), /no edits/);
});

test('editLesson: new version, old one kept in history, status "edited" (shown with a reviewer note); approve with a note', async () => {
  await Lesson.create({ skill: 'docker', name: 'Docker', status: 'ai_checked', content: content(), links: [], writer: { model: 'm', task: 'lesson' }, writtenAt: new Date(Date.now() - 3 * 86400e3), check: { passed: true } });
  const l = await editLesson(
    { skill: 'docker', note: 'review fixes', edits: [{ field: 'mistakes.0', find: 'when the container stops', replace: 'when the container is removed' }] },
    { fetchImpl: noFetch, judge: false }
  );
  assert.equal(l.version, 2);
  assert.equal(l.status, 'edited');
  assert.equal(l.edited.fromVersion, 1);
  assert.equal(l.history.length, 1);
  assert.equal(l.history[0].version, 1);
  assert.match(l.history[0].content.mistakes[0], /container stops/, 'old text kept');
  assert.match(lessonView(l, { visible: () => [] }).note, /corrected by a reviewer/);
  assert.equal(await flashLessonsToday(), 0, 'an edit does not count as a flash lesson written today');
  // an edit that breaks the lesson rules is refused and nothing changes
  await assert.rejects(editLesson({ skill: 'docker', edits: [{ field: 'example.text', set: Array(16).fill('RUN echo step').join('\n') }] }, { fetchImpl: noFetch, judge: false }), /lesson rules/);
  assert.equal((await Lesson.findOne({ skill: 'docker' })).version, 2);

  await assert.rejects(approveLesson('docker', ''), /needs a note/);
  const a = await approveLesson('docker', 'Checked by Claude in chat on 18 Dec 2026, errors fixed; approved on Kamakshi\'s instruction.');
  assert.equal(a.status, 'approved');
  assert.equal(a.version, 2, 'the approval is for the current (edited) version');
  assert.match(a.review.note, /Kamakshi/);
  assert.equal(lessonView(a, { visible: () => [] }).note, null);
  // a later edit drops the approval (it was for the old text)
  const e = await editLesson({ skill: 'docker', edits: [{ field: 'how.0', find: 'setup steps', replace: 'setup steps in order' }] }, { fetchImpl: noFetch, judge: false });
  assert.equal(e.status, 'edited');
  assert.equal(e.approvedAt, null);
  assert.equal(e.history.at(-1).status, 'approved', 'the approved version stays in the history');
});

test('demo file: a NEWER version replaces production\'s lesson (old one to history); same or older versions are left alone', async () => {
  await Lesson.create({ skill: 'react', name: 'React', status: 'ai_checked', version: 1, content: content(), links: [], writer: { model: 'm' } });
  await Lesson.create({ skill: 'sql', name: 'SQL', status: 'approved', version: 3, content: content(), links: [], writer: { model: 'm' } });
  const file = path.join(os.tmpdir(), `demo-lessons-${Date.now()}.json`);
  const ts = { createdAt: '2026-12-17T08:00:00.000Z', updatedAt: '2026-12-18T08:00:00.000Z', __v: 0 };
  fs.writeFileSync(
    file,
    JSON.stringify([
      { skill: 'react', name: 'React', status: 'approved', version: 2, review: { note: 'n' }, content: { ...content(), what: content().what + ' Edited.' }, links: [], writer: { model: 'm' }, history: [{ version: 1 }], ...ts },
      { skill: 'sql', name: 'SQL', status: 'approved', version: 2, content: content(), links: [], writer: { model: 'm' }, ...ts },
    ])
  );
  assert.deepEqual(await loadDemoLessons(file), { loaded: 0, updated: 1, skipped: 1 });
  const r = await Lesson.findOne({ skill: 'react' }).lean();
  assert.equal(r.version, 2);
  assert.equal(r.status, 'approved');
  assert.match(r.content.what, /Edited\./);
  assert.equal(r.history.at(-1).replacedBy, 'demo-file');
  assert.equal((await Lesson.findOne({ skill: 'sql' }).lean()).version, 3, 'a newer production lesson is never replaced');
  assert.deepEqual(await loadDemoLessons(file), { loaded: 0, updated: 0, skipped: 2 }, 'running again changes nothing');
  fs.unlinkSync(file);

  // an approval of the SAME version (no text change) is carried over; a lesson flagged in production stays flagged
  await Lesson.create({ skill: 'git', name: 'Git', status: 'ai_checked', version: 1, content: content(), links: [], writer: { model: 'm' } });
  await Lesson.create({ skill: 'jest', name: 'Jest', status: 'flagged', flaggedReason: 'prod', version: 1, content: content(), links: [], writer: { model: 'm' } });
  const f2 = path.join(os.tmpdir(), `demo-lessons-b-${Date.now()}.json`);
  const approved = { status: 'approved', version: 1, approvedAt: '2026-12-18T09:00:00.000Z', review: { note: 'no errors' }, content: content(), links: [], writer: { model: 'm' }, ...ts };
  fs.writeFileSync(f2, JSON.stringify([{ skill: 'git', name: 'Git', ...approved }, { skill: 'jest', name: 'Jest', ...approved }]));
  assert.deepEqual(await loadDemoLessons(f2), { loaded: 0, updated: 1, skipped: 1 });
  const g = await Lesson.findOne({ skill: 'git' }).lean();
  assert.equal(g.status, 'approved');
  assert.equal(g.review.note, 'no errors');
  assert.equal((await Lesson.findOne({ skill: 'jest' }).lean()).status, 'flagged');
  fs.unlinkSync(f2);
});

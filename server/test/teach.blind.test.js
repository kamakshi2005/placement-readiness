// Phase 8 F: Phase 10 outcome tooling: blind human-scoring sheet + comparison, and outcome items that the
// lesson did not cover.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildBlindRows, compareBlind, SHEET_COLUMNS } from '../src/services/teach/blind.js';
import { startTestApp, stopTestApp, student, makeItems } from './helpers/testApp.js';
import Item from '../src/models/Item.js';

const records = Array.from({ length: 8 }, (_, i) => ({
  answerId: `a${i}`,
  arm: i % 2 ? 'teach_first' : 'practice_only',
  skill: 'sql',
  difficulty: 'medium',
  question: `Question ${i}?`,
  keyPoints: ['one', 'two'],
  answer: `Answer ${i}`,
  aiScore: 60 + i,
  lessonCovered: i % 3 === 0,
}));

test('blind sheet: nothing that reveals the arm, the AI score or the lesson; rows shuffled; the key links back', () => {
  const { sheet, key } = buildBlindRows(records, 'seed1');
  assert.deepEqual(Object.keys(sheet[0]), SHEET_COLUMNS);
  const text = JSON.stringify(sheet);
  for (const leak of ['teach_first', 'practice_only', 'a1"', '"61"']) assert.equal(text.includes(leak), false, leak);
  assert.notDeepEqual(sheet.map((r) => r.question), records.map((r) => r.question), 'shuffled');
  assert.equal(new Set(sheet.map((r) => r.row_id)).size, 8);
  assert.deepEqual(sheet.map((r) => r.row_id), key.map((k) => k.row_id));
  assert.equal(key.find((k) => k.answer_id === 'a3').arm, 'teach_first');
  assert.deepEqual(buildBlindRows(records, 'seed1'), { sheet, key }, 'same seed, same sheet');
});

test('blind compare: AI minus human per arm and the leniency gap', () => {
  const { sheet, key } = buildBlindRows(records, 'seed2');
  const byRow = new Map(key.map((k) => [k.row_id, k]));
  // the person scores teach-first answers 10 below the AI, practice-only answers 2 below
  const filled = sheet.map((r) => {
    const k = byRow.get(r.row_id);
    return { ...r, human_score: String(Number(k.ai_score) - (k.arm === 'teach_first' ? 10 : 2)) };
  });
  filled[0].human_score = ''; // one not scored
  key.forEach((k) => (k.human_lesson_covered = k.lesson_covered_ai)); // the person agrees with every coverage mark
  const r = compareBlind(filled, key.map((k) => ({ ...k, ai_score: String(k.ai_score) })));
  assert.equal(r.unscored, 1);
  assert.equal(r.arms.teach_first.meanAiMinusHuman, 10);
  assert.equal(r.arms.practice_only.meanAiMinusHuman, 2);
  assert.equal(r.leniencyGap, 8);
  assert.equal(r.all.n, 7);
  assert.deepEqual(r.coverageAgreement, { n: 8, agree: 8 });
});

let app;
before(async () => (app = await startTestApp()));
after(stopTestApp);

test('outcome items: excludeLessonCovered picks only items JUDGED not covered (unjudged are out too)', async () => {
  const { pickItem } = await import('../src/services/adaptive/itemBank.js');
  const { user } = await student(app);
  await makeItems(['redis'], 3);
  const items = await Item.find({ skill: 'redis', level: 'easy' }).sort({ createdAt: 1 });
  assert.equal(items.length, 3);
  await Item.updateOne({ _id: items[0]._id }, { $set: { 'lessonCoverage.covered': true } });
  await Item.updateOne({ _id: items[1]._id }, { $set: { 'lessonCoverage.covered': false } });
  // items[2] unjudged
  const any = await pickItem({ userId: user._id, skill: 'redis', level: 'easy' });
  assert.ok(any, 'practice ignores coverage');
  const outcome = await pickItem({ userId: user._id, skill: 'redis', level: 'easy', excludeLessonCovered: true });
  assert.equal(String(outcome._id), String(items[1]._id));
  const none = await pickItem({ userId: user._id, skill: 'redis', level: 'easy', excludeLessonCovered: true, excludeIds: [items[1]._id] });
  assert.equal(none, null);
});

test('demo lessons: loaded for skills without a lesson; an existing lesson at the same version is never overwritten', async () => {
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const { loadDemoLessons } = await import('../src/services/teach/demoLessons.js');
  const Lesson = (await import('../src/models/Lesson.js')).default;
  const content = { what: 'w', why: 'y', how: ['a', 'b', 'c'], example: { kind: 'scenario', text: 'e' }, mistakes: ['m'], simpler: { text: 's', example: 'x' } };
  await Lesson.create({ skill: 'kafka', name: 'Kafka', status: 'approved', content, writer: { model: 'mine' } });
  const file = path.join(os.tmpdir(), `demo-lessons-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify([
    { skill: 'kafka', name: 'Kafka', status: 'ai_checked', content, writer: { model: 'demo' } },
    // as saved by lessons:write --demo: with timestamps (they conflicted with Mongoose's own once)
    { skill: 'graphql', name: 'GraphQL', status: 'ai_checked', content, writer: { model: 'demo' }, links: [], createdAt: '2026-12-17T08:00:00.000Z', updatedAt: '2026-12-17T08:00:00.000Z', __v: 0 },
  ]));
  assert.deepEqual(await loadDemoLessons(file), { loaded: 1, updated: 0, skipped: 1 });
  assert.equal((await Lesson.findOne({ skill: 'kafka' })).writer.model, 'mine');
  assert.equal((await Lesson.findOne({ skill: 'graphql' })).status, 'ai_checked');
  assert.deepEqual(await loadDemoLessons(file), { loaded: 0, updated: 0, skipped: 2 });
  assert.deepEqual(await loadDemoLessons(path.join(os.tmpdir(), 'nope.json')), { loaded: 0, updated: 0, skipped: 0 });
  fs.unlinkSync(file);
});

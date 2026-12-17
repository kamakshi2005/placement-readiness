// Phase 10 (built in Phase 8): export outcome answers for BLIND human scoring.
//
// Usage (from server/):
//   npm run study:blind-sheet                       all AI-scored outcome answers (Answer.purpose = 'outcome')
//   npm run study:blind-sheet -- --limit 40         a random subset of 40
//   npm run study:blind-sheet -- --purpose any      any AI-scored technical main answer (dry runs before Phase 10)
//
// Writes eval/study/blind-<stamp>-sheet.csv (question, key points, answer: give this to the person scoring) and
// eval/study/blind-<stamp>-KEY.csv (arm, AI score, lesson coverage: keep it away from the scorer until done).
// Score each answer 0-100 with the same rubric idea (key points covered, correct, depth, clarity), then run
//   npm run study:blind-compare -- eval/study/blind-<stamp>-sheet.csv eval/study/blind-<stamp>-KEY.csv
// After scoring, the KEY file's human_lesson_covered column (yes/no) can be filled with the lesson open, to check
// the AI's lesson-coverage marks.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomBytes } from 'crypto';
import mongoose from 'mongoose';
import Answer from '../src/models/Answer.js';
import Item from '../src/models/Item.js';
import InterviewSession from '../src/models/InterviewSession.js';
import User from '../src/models/User.js';
import { toCSV } from '../src/utils/csv.js';
import { buildBlindRows, SHEET_COLUMNS, KEY_COLUMNS } from '../src/services/teach/blind.js';
import { storedArm } from '../src/services/teach/study.js';
import { shuffled } from '../src/services/teach/assignment.js';

const args = process.argv.slice(2);
const opt = (name, d) => (args.includes(name) ? args[args.indexOf(name) + 1] : d);
const LIMIT = Number(opt('--limit', 0));
const PURPOSE = opt('--purpose', 'outcome');

await mongoose.connect(process.env.MONGO_URI);
const filter = { evaluation: { $exists: true }, status: { $in: ['answered', 'timed_out'] }, kind: { $in: [null, 'main'] }, category: 'technical' };
if (PURPOSE !== 'any') filter.purpose = PURPOSE;
const answers = await Answer.find(filter).lean();
if (!answers.length) {
  console.log(`No AI-scored ${PURPOSE === 'any' ? '' : PURPOSE + ' '}answers yet.`);
  await mongoose.disconnect();
  process.exit(0);
}
const seed = randomBytes(8).toString('hex');
const chosen = LIMIT ? shuffled(answers.map((a) => String(a._id)), seed).slice(0, LIMIT) : answers.map((a) => String(a._id));
const byId = new Map(answers.map((a) => [String(a._id), a]));
const sessions = new Map((await InterviewSession.find({ _id: { $in: answers.map((a) => a.session) } }).select('+questions.reference').lean()).map((s) => [String(s._id), s]));
const items = new Map((await Item.find({ _id: { $in: answers.map((a) => a.itemId).filter(Boolean) } }).select('lessonCoverage').lean()).map((i) => [String(i._id), i]));
const users = new Map((await User.find({ _id: { $in: answers.map((a) => a.user) } }).select('isDemo').lean()).map((u) => [String(u._id), u]));

const records = [];
for (const id of chosen) {
  const a = byId.get(id);
  const s = sessions.get(String(a.session));
  const q = s?.questions?.[a.questionIndex];
  if (!q) continue;
  const skill = q.canonicalSkills?.[0];
  const teachState = (s.adaptive?.teach || []).find((t) => t.skill === skill);
  records.push({
    answerId: id,
    arm: teachState?.arm || (await storedArm({ _id: a.user, isDemo: users.get(String(a.user))?.isDemo }, skill)),
    skill,
    difficulty: q.difficulty,
    question: q.text,
    keyPoints: (q.reference?.keyPoints || []).map((k) => k.text || k),
    answer: a.text,
    aiScore: a.score,
    lessonCovered: items.get(String(a.itemId))?.lessonCoverage?.covered,
  });
}
const { sheet, key } = buildBlindRows(records, seed);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'study');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
fs.writeFileSync(path.join(dir, `blind-${stamp}-sheet.csv`), toCSV(sheet, SHEET_COLUMNS));
fs.writeFileSync(path.join(dir, `blind-${stamp}-KEY.csv`), toCSV(key, KEY_COLUMNS));
console.log(`${sheet.length} answers -> eval/study/blind-${stamp}-sheet.csv (+ -KEY.csv: do not show it to the scorer)`);
await mongoose.disconnect();

// Phase 8: the demo's lessons (demo/lessons.json, written once with `npm run lessons:write -- --live --demo`) are
// loaded at start-up for skills that have NO lesson yet. Never overwrites a lesson (an approved or flagged one
// stays as it is); no AI call. Demo sessions never write lessons themselves (adaptive.noWrite).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Lesson from '../../models/Lesson.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../demo/lessons.json');

export async function loadDemoLessons(file = FILE) {
  if (!fs.existsSync(file)) return { loaded: 0, skipped: 0 };
  const lessons = JSON.parse(fs.readFileSync(file, 'utf8'));
  let loaded = 0;
  for (const { _id, __v, createdAt, updatedAt, ...l } of lessons) {
    // upsert with $setOnInsert: an existing lesson for the skill is never touched. The saved timestamps are
    // dropped: Mongoose sets its own, and an updatedAt in $setOnInsert conflicts with the one it adds.
    const r = await Lesson.updateOne({ skill: l.skill }, { $setOnInsert: l }, { upsert: true });
    loaded += r.upsertedCount;
  }
  return { loaded, skipped: lessons.length - loaded };
}

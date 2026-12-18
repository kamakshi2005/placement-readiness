// Phase 8: the demo's lessons (demo/lessons.json) are loaded at start-up. A skill without a lesson gets the file's
// lesson; a lesson OLDER than the file's version is replaced (the old version goes to its history), so edits and
// approvals made locally reach production with the next deploy (an approval of the same version is carried over
// too, unless production flagged the lesson). A newer production lesson is never touched. No AI call. Demo sessions never write lessons themselves (adaptive.noWrite).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Lesson, { USABLE_STATUSES } from '../../models/Lesson.js';
import { historyEntry } from './lessonWriter.js';
import { canonicalSkill } from '../skillNames.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../demo/lessons.json');

export async function loadDemoLessons(file = FILE) {
  if (!fs.existsSync(file)) return { loaded: 0, updated: 0, skipped: 0 };
  const lessons = JSON.parse(fs.readFileSync(file, 'utf8'));
  let loaded = 0;
  let updated = 0;
  // the saved timestamps are dropped: Mongoose sets its own (an updatedAt in the update conflicts with it)
  for (const { _id, __v, createdAt, updatedAt, ...l } of lessons) {
    const r = await Lesson.updateOne({ skill: l.skill }, { $setOnInsert: l }, { upsert: true });
    if (r.upsertedCount) {
      loaded++;
      continue;
    }
    const current = await Lesson.findOne({ skill: l.skill }).lean();
    // same text approved locally: carry the approval over (a lesson flagged in production stays flagged)
    if ((current.version || 1) === (l.version || 1) && l.status === 'approved' && !['approved', 'flagged'].includes(current.status)) {
      const res = await Lesson.updateOne({ _id: current._id, version: current.version }, { $set: { status: 'approved', approvedAt: l.approvedAt, review: l.review } });
      updated += res.modifiedCount;
      continue;
    }
    if ((current.version || 1) >= (l.version || 1)) continue;
    const { history, ...fields } = l;
    const res = await Lesson.updateOne(
      { _id: current._id, version: current.version },
      { $set: fields, $push: { history: historyEntry(current, 'demo-file') } }
    );
    updated += res.modifiedCount;
  }
  return { loaded, updated, skipped: lessons.length - loaded - updated };
}

/** Save the usable lessons of these skills to the demo file (after writing, editing or approving them) */
export async function exportDemoLessons(skills, file = FILE) {
  const lessons = await Lesson.find({ skill: { $in: skills }, status: { $in: USABLE_STATUSES } })
    .sort({ skill: 1 })
    .lean();
  fs.writeFileSync(file, JSON.stringify(lessons.map(({ _id, __v, ...l }) => l), null, 2) + '\n');
  return lessons.length;
}

/** The demo seed's skills (canonical + display name) */
export function demoSkills(seedFile = path.join(path.dirname(FILE), 'seed.json')) {
  const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
  const an = seed.analyses?.[0] || seed.analysis;
  return (an.results || []).map((r) => ({ skill: canonicalSkill(r.canonical || r.jdSkill), name: r.jdSkill }));
}

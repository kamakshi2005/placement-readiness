// Phase 8 (after review): human edits of a lesson's text, saved as a NEW version (the old one is kept in
// `history`). Edits are exact find/replace pairs on one field each, so a review note maps 1:1 to a change and an
// edit that no longer matches the text fails loudly instead of silently doing nothing.
//
// Edit file (server/content/lesson-edits/*.json):
//   { "skill": "docker", "note": "why", "edits": [
//       { "field": "mistakes.0", "find": "when the container stops", "replace": "when the container is removed" },
//       { "field": "example", "set": { "kind": "scenario", "text": "…" } } ] }
// Fields: what, why, how.N, example, example.text, example.language, mistakes.N, simpler.text, simpler.example.
import Lesson from '../../models/Lesson.js';
import { codeProblems, historyEntry, judgeCoverage } from './lessonWriter.js';
import { checkLinks } from './links.js';
import { commonLinksFor } from './commonLinks.js';

const FIELD = /^(what|why|example|example\.(text|language|kind)|simpler\.(text|example)|(how|mistakes)\.\d+)$/;

function getAt(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setAt(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys.at(-1)] = value;
}

/** Pure: apply edits to a copy of the content. Throws on a bad field, a missing text, or a text found twice. */
export function applyEdits(content, edits) {
  if (!Array.isArray(edits) || !edits.length) throw new Error('no edits given');
  const out = structuredClone(content);
  for (const e of edits) {
    if (!FIELD.test(e.field || '')) throw new Error(`unknown field "${e.field}"`);
    const current = getAt(out, e.field);
    if (current === undefined) throw new Error(`field "${e.field}" does not exist in this lesson`);
    if ('set' in e) {
      setAt(out, e.field, e.set);
      continue;
    }
    if (typeof current !== 'string') throw new Error(`field "${e.field}" is not text: use "set"`);
    const n = current.split(e.find).length - 1;
    if (n !== 1) throw new Error(`"${e.find}" found ${n} times in ${e.field} (must be exactly once)`);
    setAt(out, e.field, current.replace(e.find, () => e.replace));
  }
  return out;
}

/**
 * Save an edited version. Status becomes 'edited' (shown, with a note that a reviewer corrected it; approval is a
 * separate step). Links are re-verified (the allowlist may have changed); item coverage is judged again for the
 * new version (one lite call per 12 items).
 */
export async function editLesson({ skill, edits, note }, { fetchImpl, judge = true } = {}) {
  const lesson = await Lesson.findOne({ skill }).lean();
  if (!lesson) throw new Error(`no lesson for "${skill}"`);
  if (lesson.status === 'failed') throw new Error(`the "${skill}" lesson failed its check: rewrite it instead of editing`);
  const content = applyEdits(lesson.content, edits);
  const problems = codeProblems(content);
  if (problems.length) throw new Error(`the edited lesson breaks the lesson rules: ${problems.join('; ')}`);
  const links = await checkLinks([...lesson.links.map((l) => ({ url: l.url, source: l.source })), ...commonLinksFor(skill)], {
    skill,
    displayNames: [lesson.name],
    fetchImpl,
  });
  const saved = await Lesson.findOneAndUpdate(
    { _id: lesson._id, version: lesson.version }, // nobody else changed it meanwhile
    {
      $set: { content, links, status: 'edited', edited: { at: new Date(), note: String(note || ''), fromVersion: lesson.version }, approvedAt: null, review: null, flaggedReason: null },
      $inc: { version: 1 },
      $push: { history: historyEntry(lesson, 'edit') },
    },
    { returnDocument: 'after' }
  ).lean();
  if (!saved) throw new Error(`the "${skill}" lesson changed while editing; try again`);
  if (judge) await judgeCoverage(saved).catch((e) => console.warn(`[lesson] coverage ${skill}: ${e.message}`));
  return saved;
}

/** Approve the CURRENT version with a note on how it was reviewed */
export async function approveLesson(skill, note) {
  if (!note) throw new Error('an approval needs a note (how the lesson was reviewed)');
  const saved = await Lesson.findOneAndUpdate(
    { skill, status: { $in: ['ai_checked', 'edited', 'flagged'] } },
    { $set: { status: 'approved', approvedAt: new Date(), review: { note } }, $unset: { flaggedReason: 1 } },
    { returnDocument: 'after' }
  ).lean();
  if (!saved) throw new Error(`no lesson for "${skill}" that can be approved (failed lessons must be rewritten first)`);
  return saved;
}

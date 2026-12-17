// Phase 8: write lesson cards ahead of time (they are otherwise written lazily, the first time a student needs one).
//   npm run lessons:write -- --live node.js docker "rest api"     write lessons for these skills (canonical names)
//   npm run lessons:write -- --live --demo                         the demo seed's skills (then saved to demo/lessons.json)
//   npm run lessons:write -- --live --rewrite-backup               rewrite backup-model (lite) lessons with flash
//   npm run lessons:write -- --list
// Each lesson = 1 flash call (+1 after a failed check) + 1-2 lite checks + 1 lite coverage call per 12 bank items.
// The flash cap (TEACH.flashLessonsPerDay) also applies here: past it, lite writes (flagged as backup model).
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import mongoose from 'mongoose';
import Lesson from '../src/models/Lesson.js';
import { ensureLesson, rewriteLesson, flashLessonsToday } from '../src/services/teach/lessonWriter.js';
import { canonicalSkill } from '../src/services/skillNames.js';
import { TEACH } from '../src/config/teach.js';

defaultScriptMode();
const args = process.argv.slice(2).filter((a) => !['--live', '--record'].includes(a));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await mongoose.connect(process.env.MONGO_URI);

const show = (l) => `${l.skill.padEnd(28)} v${l.version} ${l.status.padEnd(10)} ${l.writer?.lastResort ? 'backup model ' : ''}links ok ${(l.links || []).filter((x) => x.ok).length}/${(l.links || []).length}${l.check?.passed ? '' : `  check: ${l.check?.notes}`}`;

if (args.includes('--list')) {
  for (const l of await Lesson.find().sort({ skill: 1 }).lean()) console.log(show(l));
} else if (args.includes('--rewrite-backup')) {
  for (const l of await Lesson.find({ 'writer.lastResort': true }).lean()) {
    if ((await flashLessonsToday()) >= TEACH.flashLessonsPerDay) {
      console.log('Flash lesson cap reached for today; stopping.');
      break;
    }
    console.log(show(await rewriteLesson(l)));
  }
} else {
  let skills = args.filter((a) => !a.startsWith('--')).map((n) => ({ skill: canonicalSkill(n), name: n }));
  if (args.includes('--demo')) {
    const seed = JSON.parse(fs.readFileSync(path.join(root, 'demo/seed.json'), 'utf8'));
    const an = seed.analyses?.[0] || seed.analysis;
    skills = (an.results || []).map((r) => ({ skill: canonicalSkill(r.canonical || r.jdSkill), name: r.jdSkill }));
  }
  for (const s of skills) {
    const before = await Lesson.findOne({ skill: s.skill }).lean();
    const l = await ensureLesson(s);
    const after = await Lesson.findOne({ skill: s.skill }).lean();
    console.log(after ? `${before ? '(existing) ' : ''}${show(after)}` : `${s.skill}: not written`);
    if (!l && after?.status === 'failed') console.log('   -> check failed twice: no lesson shown for this skill');
  }
  if (args.includes('--demo')) {
    const lessons = await Lesson.find({ skill: { $in: skills.map((s) => s.skill) }, status: { $in: ['ai_checked', 'approved'] } }).lean();
    const out = path.join(root, 'demo/lessons.json');
    fs.writeFileSync(out, JSON.stringify(lessons.map(({ _id, __v, ...l }) => l), null, 2) + '\n');
    console.log(`Saved ${lessons.length} lessons to demo/lessons.json (loaded at start-up if missing)`);
  }
}
await mongoose.disconnect();

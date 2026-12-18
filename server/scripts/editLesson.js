// Phase 8: correct a lesson's text as a NEW version (the old version is kept in the lesson's history).
//   npm run lessons:edit -- content/lesson-edits/2026-12-18-docker.json [more files…]
// Edit file: { "skill": "docker", "note": "why", "edits": [{ "field": "mistakes.0", "find": "…", "replace": "…" }] }
// (see src/services/teach/lessonEdit.js). The lesson becomes "edited" (shown, not approved); links are re-checked,
// item coverage judged again (lite, --live). Demo skills are saved to demo/lessons.json for production.
import 'dotenv/config';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import { editLesson } from '../src/services/teach/lessonEdit.js';
import { demoSkills, exportDemoLessons } from '../src/services/teach/demoLessons.js';

defaultScriptMode();
const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('Usage: npm run lessons:edit -- <edit-file.json> [...]');
  process.exit(1);
}
await mongoose.connect(process.env.MONGO_URI);
let failed = 0;
for (const f of files) {
  const spec = JSON.parse(fs.readFileSync(f, 'utf8'));
  try {
    const l = await editLesson(spec, { judge: process.env.LLM_MODE !== 'replay' });
    console.log(`${spec.skill}: v${l.edited.fromVersion} -> v${l.version} (${l.status}), ${spec.edits.length} edit(s), links ok ${l.links.filter((x) => x.ok).length}/${l.links.length}`);
  } catch (e) {
    failed++;
    console.error(`${spec.skill}: NOT edited: ${e.message}`);
  }
}
const demo = demoSkills().map((s) => s.skill);
console.log(`demo/lessons.json: ${await exportDemoLessons(demo)} lessons`);
await mongoose.disconnect();
process.exit(failed ? 1 : 0);

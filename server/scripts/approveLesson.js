// Phase 8: approve the CURRENT version of lessons (Phase 10 needs approved lessons for the study's skills).
//   node scripts/approveLesson.js sql docker --note "How it was reviewed"
// (call node directly: `npm run … -- --note` loses the flag in some shells). Demo skills are saved to
// demo/lessons.json so the approval reaches production with the next deploy.
import 'dotenv/config';
import mongoose from 'mongoose';
import { approveLesson } from '../src/services/teach/lessonEdit.js';
import { demoSkills, exportDemoLessons } from '../src/services/teach/demoLessons.js';
import { canonicalSkill } from '../src/services/skillNames.js';

const args = process.argv.slice(2);
const i = args.indexOf('--note');
const note = i >= 0 ? args[i + 1] : '';
const skills = args.filter((a, k) => !a.startsWith('--') && k !== i + 1).map(canonicalSkill);
if (!skills.length || !note) {
  console.error('Usage: node scripts/approveLesson.js <skill> [...] --note "how it was reviewed"');
  process.exit(1);
}
await mongoose.connect(process.env.MONGO_URI);
for (const s of skills) {
  const l = await approveLesson(s, note);
  console.log(`${s}: v${l.version} approved`);
}
console.log(`demo/lessons.json: ${await exportDemoLessons(demoSkills().map((d) => d.skill))} lessons`);
await mongoose.disconnect();

// Phase 7 (B2): add key points to active bank items below MIN_KEY_POINTS (easy 3, medium/hard 4).
// Batches of 6 items = 2 lite calls per batch (writer + a different checker model).
// Usage: npm run bank:keypoints -- --live      (default: replay, i.e. no real AI calls)
//        npm run bank:keypoints -- --update-seed   copy the back-filled key points of the demo bank items into
//                                                  demo/seed.json (no AI; then `npm run seed:demo` on prod)
// Before changing anything the old key points are saved to eval/adaptive/keypoints-backup-<date>.json.
// The report lists 10 random back-filled items (question, old and new key points).
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { EJSON } from 'bson';
import mongoose from 'mongoose';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import Item from '../src/models/Item.js';
import { backfillKeyPoints, missingKeyPoints } from '../src/services/adaptive/keyPointBackfill.js';
import { seededRandom } from '../src/services/mastery/bkt.js';

defaultScriptMode();
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const BATCH = 6;
const date = new Date().toISOString().slice(0, 10);
await mongoose.connect(process.env.MONGO_URI);

if (args.includes('--update-seed')) {
  const file = path.join(ROOT, 'demo', 'seed.json');
  const seed = EJSON.parse(fs.readFileSync(file, 'utf8'));
  let n = 0;
  for (const it of seed.items) {
    const db = await Item.findById(it._id).select('+reference keyPointBackfill hints').lean();
    if (db?.keyPointBackfill && !it.keyPointBackfill) {
      it.reference = db.reference;
      it.keyPointBackfill = db.keyPointBackfill;
      n++;
    }
  }
  fs.writeFileSync(file, EJSON.stringify(seed, null, 1, { relaxed: false })); // same format as buildDemoSeed.js
  console.log(`demo/seed.json: ${n} item(s) updated with back-filled key points.`);
  await mongoose.disconnect();
  process.exit(0);
}

const all = await Item.find({ active: true }).select('+reference').sort({ createdAt: 1 }).lean();
const items = all.filter((it) => missingKeyPoints(it) > 0);
console.log(`${items.length} of ${all.length} active item(s) below the key-point minimum (LLM_MODE=${process.env.LLM_MODE})`);
if (items.length && process.env.LLM_MODE !== 'replay') {
  const backup = path.join(ROOT, 'eval', 'adaptive', `keypoints-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`); // never overwrite an earlier backup
  fs.writeFileSync(backup, JSON.stringify(items.map((it) => ({ _id: it._id, level: it.level, text: it.text, keyPoints: it.reference.keyPoints })), null, 2));
  console.log(`Old key points saved to ${path.relative(ROOT, backup)}`);
}
const results = [];
for (let i = 0; i < items.length; i += BATCH) {
  try {
    results.push(...(await backfillKeyPoints(items.slice(i, i + BATCH))));
    console.log(`  batch ${i / BATCH + 1}: done`);
  } catch (e) {
    console.error(`  batch ${i / BATCH + 1} failed: ${e.message}`);
  }
}
const added = results.reduce((s, r) => s + r.added.length, 0);
const rejected = results.flatMap((r) => r.rejected);
const short = results.filter((r) => r.stillMissing > 0);
console.log(`\nDone: ${results.length} item(s), ${added} key point(s) added, ${rejected.length} proposal(s) rejected, ${short.length} item(s) still below the minimum.`);
for (const r of rejected) console.log(`  rejected: "${r.text}" (${r.why})`);
for (const r of short) console.log(`  still short: ${r.question}`);
// 10 random back-filled items for the phase report (seeded, so the list is reproducible)
const rnd = seededRandom(`keypoints-${date}`);
const sample = [...results].sort(() => rnd() - 0.5).slice(0, 10);
const report = path.join(ROOT, 'eval', 'adaptive', `keypoints-${date}.json`);
fs.writeFileSync(report, JSON.stringify({ date, added, rejected, results, sample: sample.map((r) => r._id) }, null, 2));
console.log(`\n10 random back-filled items:`);
for (const r of sample) console.log(`\n[${r.level}] ${r.question}\n  old: ${r.before.map((t) => `• ${t}`).join('\n       ')}\n  new: ${r.after.slice(r.before.length).map((t) => `+ ${t}`).join('\n       ') || '(none accepted)'}`);
console.log(`\nSaved ${path.relative(ROOT, report)}`);
await mongoose.disconnect();

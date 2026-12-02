// Phase 4: add hints to bank items written before prompt b2 (one hint per key point), and check them for
// leaks with the same rules as the c2 quality check (a different lite model than the writer).
// Batches of 8 items = 2 lite calls per batch. Items that already have hints are skipped.
// Usage: npm run bank:hints -- --live   [--limit 40]   (default: replay, i.e. no real AI calls)
//        npm run bank:hints -- --live --rewrite h1   re-writes the hints of active items back-filled with prompt h1
//        (old hints are saved to --backup <file> first, default eval/adaptive/hints-backup-<date>.json).
import 'dotenv/config';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import mongoose from 'mongoose';
import Item from '../src/models/Item.js';
import { backfillHints } from '../src/services/followups/hints.js';

defaultScriptMode();
const args = process.argv.slice(2);
const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : 100;
const BATCH = 8;

await mongoose.connect(process.env.MONGO_URI);
const rewrite = args.includes('--rewrite') ? args[args.indexOf('--rewrite') + 1] : null;
const filter = rewrite ? { active: true, 'hints.promptVersion': rewrite } : { active: true, hints: { $exists: false } };
const items = await Item.find(filter).select('+reference').sort({ createdAt: 1 }).limit(limit).lean();
console.log(`${items.length} active item(s) ${rewrite ? `with ${rewrite} hints to re-write` : 'without hints'} (LLM_MODE=${process.env.LLM_MODE})`);
if (rewrite && items.length && process.env.LLM_MODE !== 'replay') {
  const fs = await import('fs');
  const file = args.includes('--backup') ? args[args.indexOf('--backup') + 1] : `eval/adaptive/hints-backup-${new Date().toISOString().slice(0, 10)}.json`;
  fs.writeFileSync(file, JSON.stringify(items.map((it) => ({ _id: it._id, hints: it.hints, keyPoints: it.reference?.keyPoints })), null, 2));
  console.log(`Old hints saved to ${file}`);
}
const totals = { items: 0, keyPoints: 0, withHint: 0, rewritten: 0, dropped: 0 };
for (let i = 0; i < items.length; i += BATCH) {
  const batch = items.slice(i, i + BATCH);
  try {
    const out = await backfillHints(batch);
    for (const kps of out.values()) {
      totals.items++;
      totals.keyPoints += kps.length;
      totals.withHint += kps.filter((k) => k.hint).length;
      totals.rewritten += kps.filter((k) => k.hintRewritten).length;
      totals.dropped += kps.filter((k) => k.droppedHint).length;
    }
    console.log(`  batch ${i / BATCH + 1}: ${batch.length} item(s) done`);
  } catch (e) {
    console.error(`  batch ${i / BATCH + 1} failed: ${e.message}`);
  }
}
console.log(
  `Done: ${totals.items} item(s), ${totals.withHint}/${totals.keyPoints} key points have a checked hint; ${totals.rewritten} rewritten after a leak, ${totals.dropped} dropped (leaked, no safe rewrite).`
);
await mongoose.disconnect();

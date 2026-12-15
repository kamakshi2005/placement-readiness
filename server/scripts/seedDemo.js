// Phase 6: prepare a database (e.g. production) for the demo:
//   npm run seed:demo
// Loads the bank items used by demo/seed.json (upsert by id, statistics untouched), checks that the seed can be
// copied, and removes expired demo visitors. Uses no AI.
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Item from '../src/models/Item.js';
import { loadSeed, cleanupDemoUsers } from '../src/services/demo.js';

async function main() {
  const seed = loadSeed();
  if (!seed) throw new Error('demo/seed.json not found: build it first with `npm run demo:build -- --live`');
  if (!(await connectDB())) throw new Error('MONGO_URI is not set');
  let upserted = 0;
  let updated = 0;
  for (const it of seed.items || []) {
    const r = await Item.collection.updateOne({ _id: it._id }, { $setOnInsert: { ...it, stats: { n: 0, sumScore: 0, sumSqScore: 0 } } }, { upsert: true });
    upserted += r.upsertedCount;
    // Phase 7: key points back-filled after the item was first loaded (bank:keypoints -> --update-seed);
    // only items without a back-fill record are touched, statistics stay as they are
    if (it.keyPointBackfill && !r.upsertedCount) {
      const u = await Item.collection.updateOne({ _id: it._id, keyPointBackfill: { $exists: false } }, { $set: { reference: it.reference, keyPointBackfill: it.keyPointBackfill } });
      updated += u.modifiedCount;
    }
  }
  const { deleted } = await cleanupDemoUsers();
  console.log(`Demo ready: ${seed.items?.length || 0} bank items (${upserted} new, ${updated} with back-filled key points), seed has ${seed.analyses.length} analysis / ${seed.sessions.length} sessions / ${seed.answers.length} answers; removed ${deleted} expired demo visitors.`);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

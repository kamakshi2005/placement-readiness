// Phase 7 migration (additive, safe to run again): mastery snapshots get `domain: 'technical'` where missing.
// Run locally, then on production (same pattern as seed:demo):
//   npm run migrate:phase7
// Snapshots are rebuilt from the answers on the next recompute anyway (opening the Journey page recomputes),
// which also applies the Phase 7 reliability/cap to technical mastery. No AI calls, no data removed.
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import SkillMastery from '../src/models/SkillMastery.js';

export async function migratePhase7() {
  const r = await SkillMastery.collection.updateMany({ domain: { $exists: false } }, { $set: { domain: 'technical' } });
  return { snapshotsUpdated: r.modifiedCount };
}

if (process.argv[1] && process.argv[1].endsWith('migratePhase7.js')) {
  if (!(await connectDB())) throw new Error('MONGO_URI is not set');
  const r = await migratePhase7();
  const byDomain = await SkillMastery.aggregate([{ $group: { _id: '$domain', n: { $sum: 1 } } }]);
  console.log(`Phase 7 migration: ${r.snapshotsUpdated} snapshot(s) got domain=technical. Now: ${byDomain.map((d) => `${d._id} ${d.n}`).join(', ') || 'no snapshots'}.`);
  await mongoose.disconnect();
}

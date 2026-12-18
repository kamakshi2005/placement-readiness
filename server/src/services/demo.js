// Phase 6: "Try the demo". Every visitor gets their OWN temporary student account, filled with a copy of the
// fictional demo data (server/demo/seed.json: one analysis, a scored fixed interview, an adaptive session and
// the mastery history). One account per visitor because a student can only have one interview in progress, so
// a shared demo account would break as soon as two visitors practise at once. Accounts expire after 24 h and
// are deleted by the demo_cleanup job.
//
// Demo limits (Phase 6 decision 7): no new analyses and no fixed interviews (both use the scarce flash model);
// adaptive practice / assessment on EXISTING bank items only (lite models); at most DEMO.answersPerDay answers
// per visitor IP per day.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Analysis from '../models/Analysis.js';
import InterviewSession from '../models/InterviewSession.js';
import Answer from '../models/Answer.js';
import AnswerEvaluation from '../models/AnswerEvaluation.js';
import SkillMastery from '../models/SkillMastery.js';
import DemoUsage from '../models/DemoUsage.js';
import { seedDemoAptitude } from './aptitude/demoAptitude.js';
import { seedDemoHr } from './hr/demoHr.js';
import { deleteUserData } from './userData.js';
import { dayKey } from './aiQuota.js';

// aptitude answers cost no AI calls: their limit is only an abuse guard
export const DEMO = { ttlHours: 24, answersPerDay: 10, aptitudeAnswersPerDay: 100, accountsPerIpPerDay: 5 };

const SEED_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo', 'seed.json');
const { EJSON } = mongoose.mongo.BSON;

// per-user collections copied for every visitor (items are shared: loaded once by `npm run seed:demo`)
const COPIED = [
  ['analyses', Analysis],
  ['sessions', InterviewSession],
  ['answers', Answer],
  ['evaluations', AnswerEvaluation],
  ['mastery', SkillMastery],
];

let seedCache = null;
export function loadSeed() {
  if (seedCache) return seedCache;
  if (!fs.existsSync(SEED_FILE)) return null;
  seedCache = EJSON.parse(fs.readFileSync(SEED_FILE, 'utf8'), { relaxed: false });
  return seedCache;
}

/** Deep copy with every ObjectId found in `map` replaced (ids, and references between the seed docs) */
function remap(value, map) {
  if (value instanceof mongoose.Types.ObjectId) return map.get(value.toHexString()) ?? value;
  if (Array.isArray(value)) return value.map((v) => remap(v, map));
  if (value instanceof Date || value == null || typeof value !== 'object') return value;
  if (value._bsontype) return value; // other BSON values (Decimal128, …)
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, map)]));
}

/** Copy the seed's documents for a new user (fresh ids; dates shifted so the history looks recent) */
export async function copySeedTo(userId, seed = loadSeed()) {
  if (!seed) return { copied: 0 };
  const map = new Map([[seed.meta.userId.toHexString(), new mongoose.Types.ObjectId(String(userId))]]);
  for (const [name] of COPIED) for (const d of seed[name] || []) map.set(d._id.toHexString(), new mongoose.Types.ObjectId());
  let copied = 0;
  for (const [name, Model] of COPIED) {
    const docs = (seed[name] || []).map((d) => remap(d, map));
    if (docs.length) await Model.collection.insertMany(docs);
    copied += docs.length;
  }
  return { copied };
}

/** Create a temporary demo student with a copy of the demo data */
export async function createDemoUser() {
  const user = await User.create({
    name: 'Demo visitor',
    email: `demo-${crypto.randomBytes(8).toString('hex')}@demo.invalid`, // .invalid can never be a real address
    password: crypto.randomBytes(24).toString('hex'), // never shown; the demo signs in by cookie only
    role: 'student',
    isDemo: true,
    demoExpiresAt: new Date(Date.now() + DEMO.ttlHours * 3600_000),
  });
  await copySeedTo(user._id);
  await seedDemoAptitude(user._id); // Phase 7: sample aptitude progress (no AI)
  await seedDemoHr(user._id); // Phase 9: sample HR practice (stored evaluations, no AI)
  return user;
}

/** Delete expired demo accounts and all their data */
export async function cleanupDemoUsers(now = new Date()) {
  const expired = await User.find({ isDemo: true, demoExpiresAt: { $lt: now } }).select('_id').lean();
  for (const u of expired) await deleteUserData(u._id, { deleteAccount: true });
  return { deleted: expired.length };
}

/**
 * Count one demo answer for this visitor IP; false when today's limit is used up.
 * (Counted per IP, not per account: a new demo account must not reset the limit.)
 */
export async function takeDemoAnswer(ip, kind = 'interview') {
  // the IP is not stored as such: a keyed hash is enough to count per visitor
  const ipHash = crypto.createHmac('sha256', process.env.JWT_SECRET || 'demo').update(String(ip)).digest('hex').slice(0, 24);
  const key = `${dayKey()}|${ipHash}`;
  const [field, limit] = kind === 'aptitude' ? ['aptitudeAnswers', DEMO.aptitudeAnswersPerDay] : ['answers', DEMO.answersPerDay];
  const doc = await DemoUsage.findOneAndUpdate({ key }, { $inc: { [field]: 1 }, $setOnInsert: { day: dayKey() } }, { upsert: true, returnDocument: 'after' });
  if (doc[field] > limit) {
    await DemoUsage.updateOne({ key }, { $inc: { [field]: -1 } });
    return false;
  }
  return true;
}

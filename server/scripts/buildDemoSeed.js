// Phase 6: build the demo data ONCE with the real engine and save it as demo/seed.json (fictional data only).
//
//   npm run demo:build -- --live     uses AI quota: ~4–7 flash + ~40 lite requests + a few embeddings
//
// What it does, with a temporary template user (demo-template@demo.invalid):
//  1. analysis of a FICTIONAL resume against a FICTIONAL job description (the real pipeline: redaction, skill
//     extraction, matcher, judge);
//  2. a fixed interview (questions written by the AI), answered with excerpts of the reference answers of varying
//     length (full / most / half / a sentence / skipped), then scored by the real scorer;
//  3. an adaptive practice session of a few answers on bank items (same answer recipe);
//  4. export of the template user's documents + the bank items they use to demo/seed.json (MongoDB Extended JSON);
//  5. deletion of the template user and all its data (item statistics are recomputed).
// The seed contains no real person's data. Visitors get a copy (services/demo.js); `npm run seed:demo` loads the
// items into another database (production).
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import { addItemsForSkills } from '../src/services/adaptive/itemBank.js';
import { canonicalSkill } from '../src/services/skillNames.js';
import User from '../src/models/User.js';
import Analysis from '../src/models/Analysis.js';
import InterviewSession from '../src/models/InterviewSession.js';
import Answer from '../src/models/Answer.js';
import AnswerEvaluation from '../src/models/AnswerEvaluation.js';
import SkillMastery from '../src/models/SkillMastery.js';
import Item from '../src/models/Item.js';
import { runAnalysis, redactResume } from '../src/services/analysisService.js';
import { createFixedSession } from '../src/services/fixedInterview.js';
import { scoreSession } from '../src/services/scoring/evaluateSession.js';
import { startAdaptive, runAdaptiveStep } from '../src/services/adaptive/adaptiveSession.js';
import { recomputeMastery } from '../src/services/mastery/masteryService.js';
import { deleteUserData } from '../src/services/userData.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'demo', 'seed.json');
const { EJSON } = mongoose.mongo.BSON;

if (!process.argv.includes('--live')) {
  console.log('This script calls the AI (≈ 4 flash + 35 lite requests). Run it with --live.');
  process.exit(0);
}
defaultScriptMode(); // --live

// ---- fictional inputs (no real person) ----
const RESUME = `Asha Verma (fictional)
B.Tech Computer Science, 2026

Skills: JavaScript, React, HTML, CSS, Git, REST APIs, MongoDB, Python

Projects
- Campus Events Board: React single-page app with a Node.js/Express REST API and MongoDB; JWT login; deployed on a free tier.
- Expense Splitter: Python CLI that splits shared expenses and exports CSV reports.

Experience
- Web development intern, a small agency (3 months): built React components and fixed CSS layout bugs.`;

const JD = `Junior Full-Stack Developer (fictional company)

We are looking for a junior developer to build and maintain web applications.

Required:
- JavaScript and React
- Node.js and Express for REST APIs
- SQL databases (PostgreSQL)
- Docker for local development and deployment
- Git and code reviews

Nice to have:
- TypeScript
- Cloud experience (AWS)
- Automated testing (Jest)

You will work in a small team, write clean, tested code and take part in code reviews.`;

/** A fictional candidate's answer: an excerpt of the reference answer, by a fixed quality recipe */
function answerFrom(reference, quality) {
  const sentences = String(reference?.answer || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  if (quality === 'skip' || !sentences.length) return null;
  const share = { full: 1, most: 0.75, half: 0.5, brief: 0.2 }[quality];
  return sentences.slice(0, Math.max(1, Math.round(sentences.length * share))).join(' ');
}
const RECIPE = ['most', 'half', 'full', 'brief', 'half', 'skip', 'most', 'half', 'full', 'brief'];

async function answerFixed(sessionId) {
  const s = await InterviewSession.findById(sessionId).select('+questions.reference');
  for (const q of s.questions) {
    const text = answerFrom(q.reference, RECIPE[q.index % RECIPE.length]);
    await Answer.create({
      user: s.user, session: s._id, analysis: s.analysis, questionIndex: q.index, category: q.category, skills: q.skills,
      canonicalSkills: q.canonicalSkills, skillSource: q.skillSource, difficulty: q.difficulty, phase: s.phase, mode: s.mode,
      attemptNumber: s.attemptNumber, text: text || '', status: text ? 'answered' : 'skipped', shownAt: new Date(Date.now() - 600_000),
      submittedAt: new Date(), timeTakenSec: 90, timeLimitSec: q.timeLimitSec, kind: 'main',
    });
  }
  await InterviewSession.updateOne({ _id: s._id }, { $set: { status: 'completed', completedAt: new Date(), currentIndex: s.questions.length } });
}

async function answerAdaptive(sessionId, n) {
  for (let i = 0; i < n; i++) {
    await runAdaptiveStep(sessionId); // first question / score the previous answer + choose the next one
    const s = await InterviewSession.findById(sessionId).select('+questions.reference');
    if (s.status !== 'in_progress' || s.currentIndex >= s.questions.length) break;
    if (s.adaptive?.pendingRetry) {
      await InterviewSession.updateOne({ _id: s._id }, { $set: { 'adaptive.pendingRetry.declinedAt': new Date() } });
      continue;
    }
    const q = s.questions[s.currentIndex];
    const text = answerFrom(q.reference, RECIPE[(i + 3) % RECIPE.length]) || '';
    await Answer.create({
      user: s.user, session: s._id, analysis: s.analysis, questionIndex: q.index, category: q.category, skills: q.skills,
      canonicalSkills: q.canonicalSkills, skillSource: q.skillSource, difficulty: q.difficulty, phase: s.phase, mode: s.mode,
      attemptNumber: s.attemptNumber, text, status: text ? 'answered' : 'skipped', shownAt: new Date(), submittedAt: new Date(),
      timeTakenSec: 120, timeLimitSec: q.timeLimitSec, itemId: q.itemId, kind: q.kind || 'main',
    });
    await InterviewSession.updateOne({ _id: s._id }, { $set: { currentIndex: q.index + 1, [`questions.${q.index}.shownAt`]: new Date() } });
  }
  await runAdaptiveStep(sessionId);
  // end the demo session cleanly (visitors start their own)
  await InterviewSession.updateOne({ _id: sessionId, status: 'in_progress' }, { $set: { status: 'completed', completedAt: new Date(), 'adaptive.endReason': 'Demo session ended after a few questions.', 'scoring.status': 'done' }, $unset: { 'adaptive.pendingRetry': 1 } });
}

async function main() {
  if (!(await connectDB())) throw new Error('MONGO_URI is not set');
  await User.deleteMany({ email: 'demo-template@demo.invalid' });
  const user = await User.create({ name: 'Asha Verma', email: 'demo-template@demo.invalid', password: 'x'.repeat(32), role: 'student' });
  try {
    console.log('1/4 analysis…');
    const { resumeText, redactions } = redactResume(RESUME, user);
    const analysis = await runAnalysis({ userId: user._id, resumeText, redactions, resumeFileName: 'asha-verma-fictional.pdf', jdText: JD, jdTitle: 'Junior Full-Stack Developer (fictional)' });
    console.log(`   match score ${analysis.matchScore}`);

    console.log('2/4 fixed interview: questions + scoring…');
    const { sessionId } = await createFixedSession({ userId: user._id, analysisId: analysis._id, phase: 'baseline', mode: 'gap', preset: 'study' });
    await answerFixed(sessionId);
    await scoreSession(sessionId);
    await InterviewSession.updateOne({ _id: sessionId }, { $set: { resultsViewedAt: new Date() } });

    console.log('3/4 bank items for the JD skills + adaptive practice…');
    // demo visitors never write items (flash), so the bank must already cover every JD skill at every level
    const jdSkills = [...new Map(analysis.results.map((r) => [canonicalSkill(r.canonical || r.jdSkill), r.jdSkill])).entries()].map(([skill, name]) => ({ skill, name }));
    for (let i = 0; i < jdSkills.length; i += 3) await addItemsForSkills(jdSkills.slice(i, i + 3));
    const analyses = await Analysis.find({ user: user._id }).lean();
    const ad = await startAdaptive({ user, analysis, analyses, goal: 'practice', attemptNumber: 2, noWrite: true });
    await answerAdaptive(ad._id, 4);
    await recomputeMastery(user._id);

    console.log('4/4 export…');
    const pick = async (Model) => Model.collection.find({ user: user._id }).toArray();
    const answers = await pick(Answer);
    const sessions = await pick(InterviewSession);
    const itemIds = [...new Set(answers.map((a) => a.itemId).filter(Boolean).map(String))].map((x) => new mongoose.Types.ObjectId(x));
    const bankFilter = { $or: [{ _id: { $in: itemIds } }, { skill: { $in: jdSkills.map((s) => s.skill) }, active: true }] };
    const seed = {
      meta: { userId: user._id, builtAt: new Date(), note: 'Fictional demo data (scripts/buildDemoSeed.js). No real person.' },
      analyses: await pick(Analysis),
      sessions,
      answers,
      evaluations: await AnswerEvaluation.collection.find({ session: { $in: sessions.map((s) => s._id) } }).toArray(),
      mastery: await pick(SkillMastery),
      // shared bank items (generic questions, no personal data) for the job's skills + those the demo answers use;
      // loaded into production by `npm run seed:demo`
      items: (await Item.collection.find(bankFilter).toArray()).map(({ stats, ...it }) => it),
    };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, EJSON.stringify(seed, null, 1, { relaxed: false }));
    console.log(`Saved ${path.relative(ROOT, OUT)}: ${seed.analyses.length} analysis, ${sessions.length} sessions, ${answers.length} answers, ${seed.evaluations.length} evaluations, ${seed.mastery.length} skills, ${seed.items.length} items`);
  } finally {
    await deleteUserData(user._id, { deleteAccount: true });
    await mongoose.disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
